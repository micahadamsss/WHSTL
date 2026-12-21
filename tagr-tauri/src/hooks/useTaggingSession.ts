import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "../lib/tauriEnv";
import {
  BLANK_SETUP,
  applyTag,
  buildWorkingFilename,
  clipExtension,
  cloneSetup,
  composeFilename,
  customCaret,
  customTextOf,
  editingStem,
  filenameAfterTagChange,
  tagsFromStem,
  loadPresetStore,
  newPresetId,
  normalizeSetup,
  removeTag,
  savePresetStore,
  uniquePresetName,
  type AppliedTag,
  type CategoryId,
  type PresetStore,
  type TagPreset,
  type TagSetup,
} from "../tagging/model";
import type { ClipFile } from "../types/clip";
import { useLicense } from "./useLicense";
import { deleteTeamPreset, saveTeamPreset } from "../lib/license";

function stemOf(clip: ClipFile): string {
  return clip.name.slice(0, clip.name.length - clipExtension(clip.name).length);
}

function filenameFromClip(
  setup: TagSetup,
  clip: ClipFile,
  tags: AppliedTag[],
  stems: string[],
): string {
  const stem = editingStem(setup, stemOf(clip), stems);
  const custom = customTextOf(stem, setup, tags);
  if (!custom) return tags.length > 0 ? buildWorkingFilename(setup, tags, "") : "";
  return composeFilename(setup, tags, custom);
}

type ClipState = {
  tags: Record<string, AppliedTag[]>;
  typed: Record<string, string>;
  ignored: string[];
};

export type DeletedClipUndo = {
  clip: ClipFile;
  index: number;
  stash: string;
  tags: AppliedTag[];
  typed?: string;
  origin?: "file" | "user";
  ignored: boolean;
};

type UndoEntry =
  | { kind: "edit"; before: ClipState }
  | { kind: "rename" }
  | { kind: "delete"; clips: DeletedClipUndo[] };

const UNDO_LIMIT = 50;

function activePreset(store: PresetStore): TagPreset {
  return store.presets.find((p) => p.id === store.activeId) ?? store.presets[0];
}

function withoutKeys<T>(record: Record<string, T>, keys: string[]): Record<string, T> {
  const next = { ...record };
  for (const key of keys) delete next[key];
  return next;
}

export type RenameRequest = { path: string; stem: string };
export type RenameResult = { oldPath: string; path: string; name: string };

export type TaggingSession = ReturnType<typeof useTaggingSession>;

/** `primary` drives what the dashboard shows; edits apply to every clip in `targets`. */
export function useTaggingSession(
  primary: ClipFile | null,
  targets: ClipFile[],
  library: ClipFile[],
) {
  const [store, setStore] = useState<PresetStore>(() => loadPresetStore());
  const license = useLicense();
  const [setup, setSetup] = useState<TagSetup>(() => cloneSetup(activePreset(store).setup));
  const [presetName, setPresetName] = useState(() => activePreset(store).name);
  const [byClip, setByClip] = useState<Record<string, AppliedTag[]>>({});
  const [typedByClip, setTypedByClip] = useState<Record<string, string>>({});
  const byClipRef = useRef(byClip);
  const typedRef = useRef(typedByClip);
  /** Clips whose saved custom text should be ignored until the name is edited again. */
  const ignoreSavedRef = useRef(new Set<string>());
  /** `file` tags were read from the clip name and can be re-read. `user` tags were edited. */
  const originRef = useRef<Record<string, "file" | "user">>({});
  const undoRef = useRef<UndoEntry[]>([]);
  const typingBefore = useRef<ClipState | null>(null);
  const [undoCount, setUndoCount] = useState(0);
  const [typingOpen, setTypingOpen] = useState(false);
  byClipRef.current = byClip;
  typedRef.current = typedByClip;

  const snapshot = useCallback((): ClipState => {
    return {
      tags: structuredClone(byClipRef.current),
      typed: structuredClone(typedRef.current),
      ignored: [...ignoreSavedRef.current],
    };
  }, []);

  const restore = useCallback((state: ClipState) => {
    byClipRef.current = state.tags;
    typedRef.current = state.typed;
    ignoreSavedRef.current = new Set(state.ignored);
    setByClip(state.tags);
    setTypedByClip(state.typed);
  }, []);

  const pushUndo = useCallback((entry: UndoEntry) => {
    const next = [...undoRef.current, entry];
    const dropped = next.length > UNDO_LIMIT ? next.slice(0, next.length - UNDO_LIMIT) : [];
    undoRef.current = next.slice(-UNDO_LIMIT);
    setUndoCount(undoRef.current.length);
    const stashes = dropped.flatMap((item) =>
      item.kind === "delete" ? item.clips.map((clip) => clip.stash) : [],
    );
    if (stashes.length > 0 && isTauri()) void invoke("discard_deleted", { stashes });
  }, []);

  const pushEdit = useCallback(
    (before: ClipState) => {
      pushUndo({ kind: "edit", before });
    },
    [pushUndo],
  );

  useEffect(() => {
    savePresetStore(store);
  }, [store]);

  useEffect(() => {
    const teamPresets = (license?.team?.presets ?? []).map((preset) => ({
      id: preset.id,
      name: preset.name,
      setup: normalizeSetup(preset.setup ?? {}),
      scope: "team" as const,
    }));
    setStore((current) => {
      const personal = current.presets.filter((preset) => preset.scope !== "team");
      const next = [...personal, ...teamPresets];
      const same =
        next.length === current.presets.length &&
        next.every(
          (preset, index) =>
            preset.id === current.presets[index]?.id &&
            preset.name === current.presets[index]?.name &&
            JSON.stringify(preset.setup) === JSON.stringify(current.presets[index]?.setup),
        );
      if (same) return current;
      const activeId = next.some((preset) => preset.id === current.activeId)
        ? current.activeId
        : (personal[0]?.id ?? next[0]?.id ?? current.activeId);
      return { ...current, activeId, presets: next };
    });
  }, [license?.team]);

  const active = activePreset(store);
  const dirty =
    presetName !== active.name || JSON.stringify(setup) !== JSON.stringify(active.setup);

  const selectPreset = useCallback(
    (id: string) => {
      const preset = store.presets.find((p) => p.id === id);
      if (!preset) return;
      setStore((current) => ({ ...current, activeId: id }));
      setSetup(cloneSetup(preset.setup));
      setPresetName(preset.name);
    },
    [store.presets],
  );

  const newPreset = useCallback(() => {
    const preset: TagPreset = {
      id: newPresetId(),
      name: uniquePresetName(store.presets, "New preset"),
      setup: cloneSetup(BLANK_SETUP),
    };
    setStore((current) => ({
      ...current,
      activeId: preset.id,
      presets: [...current.presets, preset],
    }));
    setSetup(cloneSetup(preset.setup));
    setPresetName(preset.name);
  }, [store.presets]);

  const savePreset = useCallback(() => {
    const name = presetName.trim() || "Untitled preset";
    const active = store.presets.find((preset) => preset.id === store.activeId);
    setStore((current) => ({
      ...current,
      defaultId: current.activeId,
      presets: current.presets.map((p) =>
        p.id === current.activeId ? { ...p, name, setup: cloneSetup(setup) } : p,
      ),
    }));
    setPresetName(name);
    if (active?.scope === "team") {
      void saveTeamPreset(active.id, name, cloneSetup(setup));
    }
  }, [presetName, setup, store.activeId, store.presets]);

  const sharePreset = useCallback(() => {
    const name = presetName.trim() || "Untitled preset";
    void saveTeamPreset(null, name, cloneSetup(setup));
  }, [presetName, setup]);

  const makeDefault = useCallback(() => {
    setStore((current) => ({ ...current, defaultId: current.activeId }));
  }, []);

  const discardChanges = useCallback(() => {
    setSetup(cloneSetup(active.setup));
    setPresetName(active.name);
  }, [active]);

  const deletePreset = useCallback(() => {
    if (store.presets.length <= 1) return;
    const active = store.presets.find((preset) => preset.id === store.activeId);
    if (active?.scope === "team") void deleteTeamPreset(active.id);
    const remaining = store.presets.filter((p) => p.id !== store.activeId);
    const next = remaining[0];
    const defaultId =
      store.defaultId === store.activeId || !remaining.some((p) => p.id === store.defaultId)
        ? next.id
        : store.defaultId;
    setStore({ activeId: next.id, defaultId, presets: remaining });
    setSetup(cloneSetup(next.setup));
    setPresetName(next.name);
  }, [store]);

  const primaryKey = primary?.path ?? "";
  const targetKeys = useMemo(() => targets.map((clip) => clip.path), [targets]);
  const libraryStems = useMemo(() => library.map(stemOf), [library]);

  useEffect(() => {
    const nextTags = { ...byClipRef.current };
    let changed = false;
    for (const clip of library) {
      if (originRef.current[clip.path] === "user") continue;
      const stem = editingStem(setup, stemOf(clip), libraryStems);
      const parsed = tagsFromStem(setup, stem);
      const previous = nextTags[clip.path] ?? [];
      if (JSON.stringify(previous) !== JSON.stringify(parsed.tags)) {
        nextTags[clip.path] = parsed.tags;
        changed = true;
      }
      originRef.current[clip.path] = "file";
    }
    if (!changed) return;
    byClipRef.current = nextTags;
    setByClip(nextTags);
  }, [library, libraryStems, setup]);

  const primaryTags = primaryKey ? byClip[primaryKey] : undefined;
  const applied = useMemo(() => primaryTags ?? [], [primaryTags]);

  const extension = clipExtension(primary?.name);
  const autoStem = useMemo(() => buildWorkingFilename(setup, applied, ""), [setup, applied]);
  const typedStem = primaryKey ? typedByClip[primaryKey] : undefined;
  /** Custom text already saved into the clip's filename, with shot ranking kept at the end. */
  const fromFile =
    primary && !ignoreSavedRef.current.has(primary.path)
      ? filenameFromClip(setup, primary, applied, libraryStems)
      : "";
  const savedStem = fromFile && fromFile !== autoStem ? fromFile : undefined;
  const filenameStem = typedStem ?? savedStem ?? autoStem;
  const filenameEdited = typedStem !== undefined ? typedStem !== autoStem : savedStem !== undefined;

  const beginTyping = useCallback(() => {
    if (!typingBefore.current) typingBefore.current = snapshot();
    setTypingOpen(true);
  }, [snapshot]);

  const commitTyping = useCallback(() => {
    const before = typingBefore.current;
    typingBefore.current = null;
    setTypingOpen(false);
    if (!before) return;
    const same =
      JSON.stringify(before.typed) === JSON.stringify(typedRef.current) &&
      JSON.stringify(before.tags) === JSON.stringify(byClipRef.current);
    if (!same) pushEdit(before);
  }, [pushEdit]);

  const setFilenameStem = useCallback(
    (stem: string) => {
      if (!typingBefore.current) {
        typingBefore.current = snapshot();
        setTypingOpen(true);
      }
      for (const key of targetKeys) originRef.current[key] = "user";
      const next = { ...typedRef.current };
      for (const key of targetKeys) {
        next[key] = stem;
        ignoreSavedRef.current.delete(key);
      }
      typedRef.current = next;
      setTypedByClip(next);
    },
    [targetKeys, snapshot],
  );

  const resetFilename = useCallback(() => {
    typingBefore.current = null;
    setTypingOpen(false);
    for (const key of targetKeys) originRef.current[key] = "user";
    const before = snapshot();
    const next = withoutKeys(typedRef.current, targetKeys);
    for (const key of targetKeys) ignoreSavedRef.current.add(key);
    typedRef.current = next;
    setTypedByClip(next);
    pushEdit(before);
  }, [snapshot, pushEdit, targetKeys]);

  const updateTags = useCallback(
    (update: (list: AppliedTag[]) => AppliedTag[]) => {
      if (targetKeys.length === 0) return;
      for (const key of targetKeys) originRef.current[key] = "user";
      if (typingBefore.current) commitTyping();
      const before = snapshot();
      const nextTags = { ...byClipRef.current };
      const nextTyped = { ...typedRef.current };
      let changed = false;
      for (const clip of targets) {
        const key = clip.path;
        const oldTags = nextTags[key] ?? [];
        const newTags = update(oldTags);
        if (JSON.stringify(oldTags) !== JSON.stringify(newTags)) changed = true;
        nextTags[key] = newTags;
        const saved = ignoreSavedRef.current.has(key)
          ? undefined
          : filenameFromClip(setup, clip, oldTags, libraryStems);
        const shown = nextTyped[key] ?? (saved || undefined);
        const kept = filenameAfterTagChange(setup, oldTags, newTags, shown);
        if (kept === undefined) delete nextTyped[key];
        else nextTyped[key] = kept;
      }
      if (!changed) return;
      byClipRef.current = nextTags;
      typedRef.current = nextTyped;
      setByClip(nextTags);
      setTypedByClip(nextTyped);
      pushEdit(before);
    },
    [targetKeys, targets, setup, libraryStems, snapshot, pushEdit, commitTyping],
  );

  const pick = useCallback(
    (category: CategoryId, value: string) => updateTags((list) => applyTag(list, category, value)),
    [updateTags],
  );

  const clearCategory = useCallback(
    (category: CategoryId) => updateTags((list) => removeTag(list, category)),
    [updateTags],
  );

  const removeAt = useCallback(
    (index: number) => updateTags((list) => list.filter((_, i) => i !== index)),
    [updateTags],
  );

  const clearAll = useCallback(() => {
    if (targetKeys.length === 0) return;
    for (const key of targetKeys) originRef.current[key] = "user";
    if (typingBefore.current) commitTyping();
    const before = snapshot();
    const nextTags = { ...byClipRef.current };
    let changed = false;
    for (const clip of targets) {
      const key = clip.path;
      const oldTags = nextTags[key] ?? [];
      const typed = typedRef.current[key];
      const autoNow = buildWorkingFilename(setup, oldTags, "");
      const shown =
        typed ??
        (ignoreSavedRef.current.has(key)
          ? autoNow
          : filenameFromClip(setup, clip, oldTags, libraryStems) || autoNow);
      const cleared = buildWorkingFilename(setup, [], "");
      if (oldTags.length > 0 || shown !== cleared) changed = true;
    }
    if (!changed) return;
    for (const key of targetKeys) {
      nextTags[key] = [];
      ignoreSavedRef.current.add(key);
    }
    const nextTyped = withoutKeys(typedRef.current, targetKeys);
    byClipRef.current = nextTags;
    typedRef.current = nextTyped;
    setByClip(nextTags);
    setTypedByClip(nextTyped);
    pushEdit(before);
  }, [targetKeys, targets, setup, libraryStems, snapshot, pushEdit, commitTyping]);

  /** What Enter renames to: the working filename, including a name that is only the game tag. */
  const renamePlan = useCallback((): RenameRequest[] => {
    const plan: RenameRequest[] = [];
    for (const clip of targets) {
      const typed = typedByClip[clip.path];
      const tags = byClip[clip.path] ?? [];
      const auto = buildWorkingFilename(setup, tags, "");
      const fromFile = ignoreSavedRef.current.has(clip.path)
        ? ""
        : filenameFromClip(setup, clip, tags, libraryStems);
      const raw = (typed ?? (fromFile || auto)).trim();
      const custom = customTextOf(raw, setup, tags);
      const stem = custom === null ? raw : composeFilename(setup, tags, custom.trim()).trim();
      const currentStem = clip.name.slice(0, clip.name.length - clipExtension(clip.name).length);
      if (stem && stem !== "untitled" && stem !== currentStem) plan.push({ path: clip.path, stem });
    }
    return plan;
  }, [targets, typedByClip, byClip, setup, libraryStems]);

  const forgetClips = useCallback((paths: string[]) => {
    const tags = withoutKeys(byClipRef.current, paths);
    const typed = withoutKeys(typedRef.current, paths);
    byClipRef.current = tags;
    typedRef.current = typed;
    for (const path of paths) delete originRef.current[path];
    setByClip(tags);
    setTypedByClip(typed);
  }, []);

  const noteRename = useCallback(() => {
    pushUndo({ kind: "rename" });
  }, [pushUndo]);

  const captureClip = useCallback(
    (path: string): Omit<DeletedClipUndo, "clip" | "index" | "stash"> => ({
      tags: structuredClone(byClipRef.current[path] ?? []),
      typed: typedRef.current[path],
      origin: originRef.current[path],
      ignored: ignoreSavedRef.current.has(path),
    }),
    [],
  );

  const noteDelete = useCallback(
    (clips: DeletedClipUndo[]) => {
      if (clips.length === 0) return;
      pushUndo({ kind: "delete", clips });
    },
    [pushUndo],
  );

  const rememberDeleted = useCallback((clips: DeletedClipUndo[]) => {
    const tags = { ...byClipRef.current };
    const typed = { ...typedRef.current };
    for (const clip of clips) {
      tags[clip.clip.path] = clip.tags;
      if (clip.typed !== undefined) typed[clip.clip.path] = clip.typed;
      if (clip.origin) originRef.current[clip.clip.path] = clip.origin;
      else delete originRef.current[clip.clip.path];
      if (clip.ignored) ignoreSavedRef.current.add(clip.clip.path);
      else ignoreSavedRef.current.delete(clip.clip.path);
    }
    byClipRef.current = tags;
    typedRef.current = typed;
    setByClip(tags);
    setTypedByClip(typed);
  }, []);

  const dropDeleteUndos = useCallback((): string[] => {
    const stashes = undoRef.current.flatMap((entry) =>
      entry.kind === "delete" ? entry.clips.map((clip) => clip.stash) : [],
    );
    const kept = undoRef.current.filter((entry) => entry.kind !== "delete");
    undoRef.current = kept;
    setUndoCount(kept.length);
    return stashes;
  }, []);

  /** Undoes the newest tag edit, custom-text edit, rename, or deleted clip. */
  const undo = useCallback((): "edit" | "rename" | { kind: "delete"; clips: DeletedClipUndo[] } | null => {
    if (typingBefore.current) {
      restore(typingBefore.current);
      typingBefore.current = null;
      setTypingOpen(false);
      return "edit";
    }
    const entry = undoRef.current.pop();
    setUndoCount(undoRef.current.length);
    if (!entry) return null;
    if (entry.kind === "edit") {
      restore(entry.before);
      return "edit";
    }
    if (entry.kind === "delete") return { kind: "delete", clips: entry.clips };
    return "rename";
  }, [restore]);

  /** Carries tags over to the clips' new paths after a rename on disk. */
  const followRenames = useCallback((results: RenameResult[]) => {
    const move = <T>(record: Record<string, T>) => {
      const next = { ...record };
      for (const { oldPath, path } of results) {
        if (oldPath in next) {
          next[path] = next[oldPath];
          delete next[oldPath];
        }
      }
      return next;
    };
    const tags = move(byClipRef.current);
    const typed = withoutKeys(
      typedRef.current,
      results.map((r) => r.oldPath),
    );
    byClipRef.current = tags;
    typedRef.current = typed;
    for (const { oldPath, path } of results) {
      originRef.current[path] = originRef.current[oldPath] ?? "user";
      delete originRef.current[oldPath];
    }
    setByClip(tags);
    setTypedByClip(typed);
  }, []);

  return {
    setup,
    setSetup,
    presets: store.presets,
    activePresetId: store.activeId,
    isDefaultProfile: store.defaultId === store.activeId,
    defaultPresetId: store.defaultId,
    presetName,
    setPresetName,
    dirty,
    selectPreset,
    newPreset,
    savePreset,
    sharePreset,
    canSharePreset: Boolean(license?.team),
    makeDefault,
    discardChanges,
    deletePreset,
    applied,
    tagsByClip: byClip,
    filenameStem,
    filenameExtension: extension,
    filenameEdited,
    setFilenameStem,
    resetFilename,
    pick,
    clearCategory,
    removeAt,
    clearAll,
    renamePlan,
    followRenames,
    forgetClips,
    captureClip,
    noteDelete,
    rememberDeleted,
    dropDeleteUndos,
    targetCount: targetKeys.length,
    canTag: targetKeys.length > 0,
    beginTyping,
    commitTyping,
    noteRename,
    undo,
    canUndo: undoCount > 0 || typingOpen,
    caretFor: (shown: string) => customCaret(shown, setup, applied),
  };
}
