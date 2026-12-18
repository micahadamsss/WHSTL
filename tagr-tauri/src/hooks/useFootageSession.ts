import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ClipFile } from "../types/clip";
import type { DeletedClipUndo, RenameRequest, RenameResult } from "./useTaggingSession";
import { clearPreviewCache, warmClips } from "../lib/previews";
import { proxyCacheGb } from "../lib/proxyCache";
import { proxyPlaybackEnabled, syncProxyPlayback, useProxyPlayback } from "../lib/proxyPlayback";
import { isTauri } from "../lib/tauriEnv";

const LAST_FOLDER_KEY = "tagr.lastFolder";

export type SelectMode = "single" | "toggle" | "range";

type Selection = {
  indices: number[];
  /** The clip shown in the player and dashboard. */
  primary: number | null;
  /** Where a Shift-click range starts. */
  anchor: number | null;
};

const EMPTY: Selection = { indices: [], primary: null, anchor: null };

function only(index: number): Selection {
  return { indices: [index], primary: index, anchor: index };
}

const UNDO_LIMIT = 50;

type RenameBatch = { results: RenameResult[]; separator: string; selection: Selection };

function fileStem(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function useFootageSession() {
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const [clips, setClips] = useState<ClipFile[]>([]);
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const [selection, setSelection] = useState<Selection>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<RenameBatch[]>([]);
  const [scanId, setScanId] = useState(0);
  const [readyScan, setReadyScan] = useState(0);
  const [proxyProgress, setProxyProgress] = useState(1);
  const [proxyReady, setProxyReady] = useState(false);
  const [unplayable, setUnplayable] = useState<string[]>([]);
  const batchRef = useRef(0);
  const proxyRun = useRef(0);
  const folderRef = useRef<string | null>(null);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;

  const scanFolder = useCallback(async (path: string) => {
    if (!isTauri()) {
      setError("Folder scan requires the Tauri app (npm run tauri dev).");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await invoke<ClipFile[]>("scan_video_folder", { folder: path });
      clipsRef.current = result;
      setClips(result);
      setHistory([]);
      if (folderRef.current !== path) {
        clearPreviewCache();
        folderRef.current = path;
      }
      if (proxyPlaybackEnabled()) {
        void warmClips(result.map((clip) => clip.path));
      }
      setFolderPath(path);
      setSelection(result.length > 0 ? only(0) : EMPTY);
      setUnplayable([]);
      setScanId((current) => current + 1);
      localStorage.setItem(LAST_FOLDER_KEY, path);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      clipsRef.current = [];
      setClips([]);
      setSelection(EMPTY);
    } finally {
      setLoading(false);
    }
  }, []);

  const pickFolder = useCallback(async () => {
    if (!isTauri()) {
      setError("Folder picker requires the Tauri app (npm run tauri dev).");
      return;
    }
    setPickingFolder(true);
    try {
      const picked = await open({
        directory: true,
        multiple: false,
        title: "Choose footage folder",
      });
      if (typeof picked === "string") {
        await scanFolder(picked);
      }
    } finally {
      setPickingFolder(false);
    }
  }, [scanFolder]);

  const proxyPlayback = useProxyPlayback();

  // One proxy at a time. The open clip is moved to the front of the encode queue.
  const proxyActive = isTauri() && proxyPlayback && scanId > 0 && readyScan !== scanId;

  useEffect(() => {
    if (!isTauri()) return;
    if (!proxyPlayback) {
      proxyRun.current += 1;
      setProxyReady(false);
      setProxyProgress(1);
      setReadyScan(scanId);
      clearPreviewCache();
      return;
    }
    setReadyScan(0);
  }, [proxyPlayback, scanId]);

  useEffect(() => {
    if (!proxyActive) return;
    const clipsNow = clipsRef.current;
    const primary = selectionRef.current.primary;
    const ordered = clipsNow.map((clip) => clip.path);
    const paths =
      primary !== null && ordered[primary]
        ? [...ordered.slice(primary), ...ordered.slice(0, primary)]
        : ordered;
    if (paths.length === 0) {
      setProxyReady(true);
      setReadyScan(scanId);
      setProxyProgress(1);
      return;
    }
    const runId = (proxyRun.current += 1);
    const scan = scanId;
    let cancelled = false;
    let batch = (batchRef.current += 1);
    setProxyReady(false);
    setProxyProgress(0);

    const start = async () => {
      const stop = await listen<{ batch: number; progress: number }>(
        "proxy-batch-progress",
        (event) => {
          if (cancelled || event.payload.batch !== batch) return;
          setProxyProgress(event.payload.progress);
        },
      );
      if (cancelled) {
        stop();
        return;
      }
      let pending = paths;
      let ready = false;
      let report: string | null = null;
      try {
        if (paths[0]) await invoke("focus_proxy", { path: paths[0] });
        await invoke("set_proxy_cache_limit", { gigabytes: proxyCacheGb() });
        for (let attempt = 0; attempt < 3 && pending.length > 0; attempt += 1) {
          if (proxyRun.current !== runId) return;
          const outcome = await invoke<{
            completed: boolean;
            failed: string[];
            unplayable: string[];
          }>("prepare_proxies", {
            paths: pending,
            batch,
          });
          if (proxyRun.current !== runId) return;
          // A newer import owns the queue. Retrying here would fight it.
          if (!outcome.completed) {
            if (attempt === 2) break;
            batch = batchRef.current += 1;
            continue;
          }
          setUnplayable(outcome.unplayable);
          if (outcome.failed.length === 0) {
            ready = true;
            report = null;
            break;
          }
          const names = outcome.unplayable.length > 0 ? outcome.unplayable : outcome.failed;
          const label = names.map((path) => path.split(/[\\/]/).pop() ?? path).join(", ");
          report =
            outcome.unplayable.length > 0
              ? `Couldn't open or build a proxy for ${label}.`
              : `Couldn't build a proxy for ${label}.`;
          pending = outcome.failed;
          if (attempt === 2) break;
          batch = batchRef.current += 1;
        }
      } catch {
        ready = false;
      } finally {
        stop();
        if (proxyRun.current === runId) {
          setProxyProgress(1);
          setProxyReady(ready);
          setReadyScan(scan);
          if (report) setError(report);
          else if (ready) {
            setError((current) =>
              current?.startsWith("Couldn't open or build a proxy") ||
              current?.startsWith("Couldn't build a proxy")
                ? null
                : current,
            );
          }
        }
      }
    };
    void start();

    return () => {
      cancelled = true;
    };
  }, [proxyActive, scanId]);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    void (async () => {
      await syncProxyPlayback();
      if (cancelled) return;
      const saved = localStorage.getItem(LAST_FOLDER_KEY);
      if (saved) {
        await scanFolder(saved);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [scanFolder]);

  const selectClip = useCallback((index: number, mode: SelectMode = "single") => {
    setSelection((current) => {
      if (mode === "toggle") {
        if (!current.indices.includes(index)) {
          return { indices: [...current.indices, index], primary: index, anchor: index };
        }
        const indices = current.indices.filter((i) => i !== index);
        if (indices.length === 0) return current;
        const primary = current.primary === index ? indices[indices.length - 1] : current.primary;
        return { indices, primary, anchor: primary };
      }
      if (mode === "range" && current.anchor !== null) {
        const [from, to] =
          current.anchor < index ? [current.anchor, index] : [index, current.anchor];
        const indices = Array.from({ length: to - from + 1 }, (_, i) => from + i);
        return { indices, primary: index, anchor: current.anchor };
      }
      return only(index);
    });
  }, []);

  /** Moves to the clip after the last selected one; returns false at the end of the bin. */
  const selectNext = useCallback(() => {
    const last = Math.max(-1, ...selection.indices);
    if (last + 1 >= clips.length) return false;
    setSelection(only(last + 1));
    return true;
  }, [selection.indices, clips.length]);

  const selectPrevious = useCallback(() => {
    const first = Math.min(clips.length, ...selection.indices);
    if (first <= 0) return false;
    setSelection(only(first - 1));
    return true;
  }, [selection.indices, clips.length]);

  const applyRenames = useCallback(
    async (requests: RenameRequest[], separator: string): Promise<RenameResult[]> => {
      const results = await invoke<RenameResult[]>("rename_clips", { requests, separator });
      const byOldPath = new Map(results.map((r) => [r.oldPath, r]));
      setClips((current) =>
        current.map((clip) => {
          const renamed = byOldPath.get(clip.path);
          return renamed ? { ...clip, path: renamed.path, name: renamed.name } : clip;
        }),
      );
      return results;
    },
    [],
  );

  const renameClips = useCallback(
    async (requests: RenameRequest[], separator: string): Promise<RenameResult[]> => {
      if (requests.length === 0) return [];
      const results = await applyRenames(requests, separator);
      const changed = results.filter((r) => r.oldPath !== r.path);
      if (changed.length > 0) {
        setHistory((current) =>
          [...current, { results: changed, separator, selection }].slice(-UNDO_LIMIT),
        );
      }
      return results;
    },
    [applyRenames, selection],
  );

  /** Moves the files out of the folder and drops them from the bin. Undo can put them back. */
  const deleteClips = useCallback(async (paths: string[], order?: string[]): Promise<{ path: string; stash: string }[]> => {
    if (!isTauri()) throw new Error("Deleting clips runs in the desktop app.");
    if (paths.length === 0) return [];
    const outcome = await invoke<{ deleted: { path: string; stash: string }[]; error: string | null }>(
      "delete_clips",
      { paths },
    );
    const gone = new Set(outcome.deleted.map((item) => item.path));
    const current = clipsRef.current;
    const keep = current.filter((clip) => !gone.has(clip.path));
    clipsRef.current = keep;
    setClips(keep);
    if (gone.size > 0) {
      const sequence = order ?? current.map((clip) => clip.path);
      let lastGone = -1;
      sequence.forEach((path, index) => {
        if (gone.has(path)) lastGone = index;
      });
      const nextPath =
        sequence.slice(lastGone + 1).find((path) => !gone.has(path)) ??
        [...sequence.slice(0, Math.max(lastGone, 0))].reverse().find((path) => !gone.has(path));
      const nextIndex = nextPath ? keep.findIndex((clip) => clip.path === nextPath) : -1;
      setSelection(nextIndex < 0 ? EMPTY : only(nextIndex));
    }
    setHistory((batches) =>
      batches.filter((batch) =>
        batch.results.every((result) => !gone.has(result.path) && !gone.has(result.oldPath)),
      ),
    );
    if (gone.size === 0 && outcome.error) throw new Error(outcome.error);
    if (outcome.error) setError(outcome.error);
    return outcome.deleted;
  }, []);

  /** Puts a deleted clip back in the folder and the bin. */
  const restoreDeleted = useCallback(async (items: DeletedClipUndo[]): Promise<{ restored: string[]; error: string | null }> => {
    if (!isTauri() || items.length === 0) return { restored: [], error: null };
    const outcome = await invoke<{ restored: string[]; error: string | null }>("restore_deleted", {
      items: items.map((item) => ({ path: item.clip.path, stash: item.stash })),
    });
    const back = new Set(outcome.restored);
    const returning = items.filter((item) => back.has(item.clip.path));
    if (returning.length > 0) {
      const next = [...clipsRef.current];
      for (const item of [...returning].sort((a, b) => a.index - b.index)) {
        const index = Math.min(Math.max(item.index, 0), next.length);
        next.splice(index, 0, item.clip);
      }
      clipsRef.current = next;
      setClips(next);
      const paths = new Set(returning.map((item) => item.clip.path));
      const indices = next.flatMap((clip, index) => (paths.has(clip.path) ? [index] : []));
      setSelection(
        indices.length > 0
          ? { indices, primary: indices[0], anchor: indices[0] }
          : EMPTY,
      );
      if (proxyPlaybackEnabled()) {
        void warmClips([...paths]);
      }
    }
    return outcome;
  }, []);

  const purgeDeleted = useCallback(async () => {
    if (!isTauri()) return;
    await invoke("purge_undo_stash");
  }, []);

  const discardDeleted = useCallback(async (stashes: string[]) => {
    if (!isTauri() || stashes.length === 0) return;
    await invoke("discard_deleted", { stashes });
  }, []);

  /** Puts the last renamed batch back to its old names and reselects those clips. */
  const undoRename = useCallback(async (): Promise<RenameResult[]> => {
    const last = history[history.length - 1];
    if (!last) return [];
    const requests = last.results.map((r) => ({ path: r.path, stem: fileStem(r.oldPath) }));
    const results = await applyRenames(requests, last.separator);
    setHistory((current) => current.slice(0, -1));
    setSelection(last.selection);
    return results;
  }, [history, applyRenames]);

  const selectedIndices = useMemo(
    () => [...selection.indices].sort((a, b) => a - b),
    [selection.indices],
  );
  const selectedClips = useMemo(
    () => selectedIndices.map((i) => clips[i]).filter(Boolean),
    [selectedIndices, clips],
  );
  const selectedIndex = selection.primary;
  const selectedClip = selectedIndex !== null && clips[selectedIndex] ? clips[selectedIndex] : null;
  const selectedPath = selectedClip?.path;
  useEffect(() => {
    if (!isTauri() || !selectedPath) return;
    void invoke("focus_proxy", { path: selectedPath });
  }, [selectedPath]);

  return {
    folderPath,
    clips,
    selectedIndex,
    selectedIndices,
    selectedClip,
    selectedClips,
    loading,
    pickingFolder,
    error,
    setError,
    pickFolder,
    scanFolder,
    selectClip,
    selectNext,
    selectPrevious,
    renameClips,
    deleteClips,
    restoreDeleted,
    purgeDeleted,
    discardDeleted,
    undoRename,
    canUndoRename: history.length > 0,
    proxyActive,
    proxyProgress,
    proxyReady,
    unplayable,
  };
}
