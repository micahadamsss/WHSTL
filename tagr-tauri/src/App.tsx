import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Panel, PanelGroup } from "react-resizable-panels";
import { AmbientBackground } from "./components/AmbientBackground";
import { ClipInfoPanel } from "./components/ClipInfoPanel";
import { ClipList } from "./components/ClipList";
import { FootageSelect } from "./components/FootageSelect";
import { ResizeHandle } from "./components/ResizeHandle";
import { Sidebar } from "./components/Sidebar";
import { TagBubbles } from "./components/TagBubbles";
import { TaggingPanel } from "./components/TaggingPanel";
import { SettingsDialog } from "./components/SettingsDialog";
import { SetupDialog, TaggingSetupPanel } from "./components/TaggingSetupPanel";
import { VideoPanel } from "./components/VideoPanel";
import { useFootageSession } from "./hooks/useFootageSession";
import { useTaggingSession } from "./hooks/useTaggingSession";
import { hotkeyLabel, isTypingTarget } from "./tagging/hotkeys";
import { orderClips, type BinSort, type BinView } from "./lib/bin";
import { usePanelLayout } from "./lib/panelLayout";

const BIN_VIEW_KEY = "tagr.binView";
const BIN_SORT_KEY = "tagr.binSort";
const AUTOPLAY_KEY = "tagr.autoplay";
const MUTED_KEY = "tagr.muted";

export default function App() {
  const footage = useFootageSession();
  const { layout } = usePanelLayout();
  const { clips, selectedIndex, selectedIndices, selectedClip, selectedClips } = footage;
  const tagging = useTaggingSession(selectedClip, selectedClips, clips);
  const [setupOpen, setSetupOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const playRef = useRef<(() => void) | null>(null);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const renaming = useRef(false);
  const deleting = useRef(false);
  const filenameRef = useRef<HTMLInputElement>(null);
  const [playToken, setPlayToken] = useState(0);
  const [renamePulse, setRenamePulse] = useState(0);
  const [binView, setBinView] = useState<BinView>(() =>
    localStorage.getItem(BIN_VIEW_KEY) === "gallery" ? "gallery" : "list",
  );
  const [binSort, setBinSort] = useState<BinSort>(() => {
    const saved = localStorage.getItem(BIN_SORT_KEY);
    return saved === "none" || saved === "created" || saved === "tags" ? saved : "name";
  });
  const [autoplay, setAutoplay] = useState(() => localStorage.getItem(AUTOPLAY_KEY) !== "0");
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTED_KEY) === "1");
  const resumeTyping = useRef(false);
  const seenClip = useRef<string | null>(null);
  const entries = useMemo(
    () => orderClips(clips, binSort, tagging.tagsByClip, tagging.setup),
    [clips, binSort, tagging.tagsByClip, tagging.setup],
  );
  const visibleAt = entries.findIndex((entry) => entry.index === selectedIndex);

  const stepClip = useCallback(
    (dir: 1 | -1) => {
      if (entries.length === 0) return false;
      const at = entries.findIndex((entry) => entry.index === selectedIndex);
      const next = entries[at + dir];
      if (!next) return false;
      footage.selectClip(next.index);
      return true;
    },
    [entries, selectedIndex, footage],
  );

  useEffect(() => {
    localStorage.setItem(BIN_VIEW_KEY, binView);
    localStorage.setItem(BIN_SORT_KEY, binSort);
    localStorage.setItem(AUTOPLAY_KEY, autoplay ? "1" : "0");
    localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
  }, [binView, binSort, autoplay, muted]);

  const renameAndNext = useCallback(async () => {
    if (renaming.current || !tagging.canTag) return;
    const keepTyping = document.activeElement === filenameRef.current;
    renaming.current = true;
    const advance = () => {
      if (keepTyping) resumeTyping.current = true;
      if (!stepClip(1)) resumeTyping.current = false;
    };
    try {
      tagging.commitTyping();
      const results = await footage.renameClips(tagging.renamePlan(), tagging.setup.separator);
      tagging.followRenames(results);
      if (results.length > 0) tagging.noteRename();
      footage.setError(null);
      if (results.length > 0) {
        setRenamePulse((n) => n + 1);
        window.setTimeout(advance, 460);
      } else {
        advance();
      }
    } catch (e) {
      footage.setError(e instanceof Error ? e.message : String(e));
    } finally {
      renaming.current = false;
    }
  }, [footage, tagging, stepClip]);

  const requestDelete = useCallback(async () => {
    if (!tagging.canTag || deleting.current) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    const paths = selectedClips.map((clip) => clip.path);
    deleting.current = true;
    setDeleteArmed(false);
    try {
      const places = new Map(footage.clips.map((clip, index) => [clip.path, { clip, index }]));
      const remembered = new Map(paths.map((path) => [path, tagging.captureClip(path)]));
      const stashed = await footage.deleteClips(
        paths,
        entries.map((entry) => entry.clip.path),
      );
      tagging.forgetClips(stashed.map((item) => item.path));
      tagging.noteDelete(
        stashed.flatMap((item) => {
          const place = places.get(item.path);
          const prior = remembered.get(item.path);
          if (!place || !prior) return [];
          return [{ ...place, ...prior, stash: item.stash }];
        }),
      );
      footage.setError(null);
    } catch (e) {
      footage.setError(e instanceof Error ? e.message : String(e));
    } finally {
      deleting.current = false;
    }
  }, [deleteArmed, entries, footage, selectedClips, tagging]);

  const focusFilename = useCallback(() => {
    const input = filenameRef.current;
    if (!input || input.disabled) return;
    const pos = tagging.caretFor(input.value);
    input.focus();
    input.setSelectionRange(pos, pos);
  }, [tagging]);

  const focusFilenameRef = useRef(focusFilename);
  focusFilenameRef.current = focusFilename;
  useEffect(() => {
    const path = selectedClip?.path ?? "";
    const previous = seenClip.current;
    seenClip.current = path;
    if (previous === null || previous === path || !resumeTyping.current) return;
    resumeTyping.current = false;
    focusFilenameRef.current();
  }, [selectedClip?.path]);

  const openedFolder = useRef<string | null>(null);
  useEffect(() => {
    const folder = footage.folderPath;
    if (!folder) return;
    const previous = openedFolder.current;
    openedFolder.current = folder;
    if (previous === null || previous === folder) return;
    const stashes = tagging.dropDeleteUndos();
    void footage.discardDeleted(stashes);
  }, [footage.folderPath, footage.discardDeleted, tagging.dropDeleteUndos]);

  useEffect(() => {
    setDeleteArmed(false);
  }, [selectedClip?.path, tagging.targetCount]);

  useEffect(() => {
    if (!deleteArmed) return;
    const timer = window.setTimeout(() => setDeleteArmed(false), 4000);
    return () => window.clearTimeout(timer);
  }, [deleteArmed]);

  const undoRename = useCallback(async () => {
    if (renaming.current || !footage.canUndoRename) return;
    renaming.current = true;
    try {
      tagging.followRenames(await footage.undoRename());
      footage.setError(null);
    } catch (e) {
      footage.setError(e instanceof Error ? e.message : String(e));
    } finally {
      renaming.current = false;
    }
  }, [footage, tagging]);

  const undoLast = useCallback(async () => {
    const kind = tagging.undo();
    if (kind === "edit") return;
    if (kind && typeof kind === "object") {
      try {
        const outcome = await footage.restoreDeleted(kind.clips);
        const restored = new Set(outcome.restored);
        tagging.rememberDeleted(kind.clips.filter((clip) => restored.has(clip.clip.path)));
        const failed = kind.clips.filter((clip) => !restored.has(clip.clip.path));
        if (failed.length > 0) tagging.noteDelete(failed);
        footage.setError(outcome.error);
      } catch (e) {
        tagging.noteDelete(kind.clips);
        footage.setError(e instanceof Error ? e.message : String(e));
      }
      return;
    }
    if (kind !== "rename" && !footage.canUndoRename) return;
    await undoRename();
  }, [footage, tagging, undoRename]);

  useEffect(() => {
    if (setupOpen || settingsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      const typing = isTypingTarget(event.target);
      const filename = filenameRef.current;
      if (
        event.key === "Tab" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (filename && event.target === filename) {
          event.preventDefault();
          filename.blur();
          return;
        }
        if (typing) return;
        event.preventDefault();
        focusFilename();
        return;
      }
      if (event.code === "KeyZ" && event.metaKey && !event.shiftKey && !event.altKey) {
        if (typing && event.target !== filename) return;
        event.preventDefault();
        void undoLast();
        return;
      }
      if (typing) return;
      if (event.key === "Escape" && deleteArmed) {
        event.preventDefault();
        setDeleteArmed(false);
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        stepClip(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (
        (event.key === "Backspace" || event.key === "Delete") &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        void requestDelete();
        return;
      }
      if (
        event.code === "Space" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        event.preventDefault();
        playRef.current?.();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        void renameAndNext();
        return;
      }
      const key = hotkeyLabel(event);
      const appAction = key ? tagging.setup.appHotkeys?.[key] : undefined;
      if (appAction) {
        event.preventDefault();
        if (appAction === "delete") void requestDelete();
        else if (appAction === "rename") void renameAndNext();
        else if (appAction === "play") playRef.current?.();
        else if (appAction === "filename") focusFilename();
        else if (appAction === "undo") void undoLast();
        return;
      }
      const binding = key ? tagging.setup.hotkeys[key] : undefined;
      if (binding && tagging.canTag) {
        event.preventDefault();
        tagging.pick(binding.category, binding.value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    setupOpen,
    settingsOpen,
    deleteArmed,
    renameAndNext,
    undoLast,
    requestDelete,
    stepClip,
    focusFilename,
    tagging,
  ]);

  const nextClip = visibleAt >= 0 ? (entries[visibleAt + 1]?.clip ?? null) : null;
  const previousClip = visibleAt > 0 ? (entries[visibleAt - 1]?.clip ?? null) : null;

  return (
    <>
      <AmbientBackground />
      <div className={`app-shell app-shell--layout-${layout}`}>
        <Sidebar
          settingsOpen={settingsOpen}
          onOpenSettings={() => {
            setSetupOpen(false);
            setSettingsOpen(true);
          }}
        />

        {setupOpen && <SetupDialog session={tagging} onClose={() => setSetupOpen(false)} />}
        {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}

        {layout === "1" ? (
          <PanelGroup
            direction="horizontal"
            autoSaveId="tagr.layout.columns.v3"
            className="app-shell__workspace"
          >
            <Panel defaultSize={64} minSize={42} className="layout-panel">
              <div className="middle-stack">
                <div className="above-player">
                  <FootageSelect
                    folderPath={footage.folderPath}
                    loading={footage.loading}
                    error={footage.error}
                    onPickFolder={() => void footage.pickFolder()}
                  />
                  <TaggingSetupPanel
                    session={tagging}
                    onEdit={() => {
                      setSettingsOpen(false);
                      setSetupOpen(true);
                    }}
                  />
                </div>
                <div className="middle-stack__player">
                  <VideoPanel
                    clip={selectedClip}
                    nextClip={nextClip}
                    previousClip={previousClip}
                    playRef={playRef}
                    playToken={playToken}
                    autoplay={autoplay}
                    onAutoplayChange={setAutoplay}
                    muted={muted}
                    onMutedChange={setMuted}
                    covered={setupOpen || settingsOpen || footage.pickingFolder}
                    setup={tagging.setup}
                    applied={tagging.applied}
                    onPreviousClip={visibleAt > 0 ? () => stepClip(-1) : undefined}
                    onNextClip={
                      visibleAt >= 0 && visibleAt < entries.length - 1
                        ? () => stepClip(1)
                        : undefined
                    }
                    footer={
                      <TagBubbles
                        setup={tagging.setup}
                        tags={tagging.applied}
                        onRemove={tagging.removeAt}
                        renamePulse={renamePulse}
                      />
                    }
                  />
                </div>
                <ClipInfoPanel clip={selectedClip} placement="bar" />
              </div>
            </Panel>
            <ResizeHandle axis="x" />
            <Panel defaultSize={36} minSize={22} maxSize={50} className="layout-panel">
              <PanelGroup
                direction="vertical"
                autoSaveId="tagr.layout.right.v3"
                style={{ height: "auto", flex: "1 1 0", minHeight: 0 }}
              >
                <Panel defaultSize={42} minSize={16} className="layout-panel">
                  <ClipList
                    entries={entries}
                    primaryIndex={selectedIndex}
                    selectedIndices={selectedIndices}
                    onSelect={(index, mode) => {
                      footage.selectClip(index, mode);
                      setPlayToken((n) => n + 1);
                    }}
                    view={binView}
                    sort={binSort}
                    onViewChange={setBinView}
                    onSortChange={setBinSort}
                  />
                </Panel>
                <ResizeHandle axis="y" />
                <Panel defaultSize={58} minSize={24} className="layout-panel">
                  <TaggingPanel
                    setup={tagging.setup}
                    applied={tagging.applied}
                    filenameStem={tagging.filenameStem}
                    filenameExtension={tagging.filenameExtension}
                    filenameEdited={tagging.filenameEdited}
                    targetCount={tagging.targetCount}
                    canTag={tagging.canTag}
                    onFilenameChange={tagging.setFilenameStem}
                    onFilenameReset={tagging.resetFilename}
                    onFilenameSubmit={() => void renameAndNext()}
                    onPick={tagging.pick}
                    onClearCategory={tagging.clearCategory}
                    onClearAll={tagging.clearAll}
                    filenameRef={filenameRef}
                    deleteArmed={deleteArmed}
                    onDelete={() => void requestDelete()}
                    onCancelDelete={() => setDeleteArmed(false)}
                    onUndo={
                      tagging.canUndo || footage.canUndoRename ? () => void undoLast() : undefined
                    }
                    onFilenameBlur={tagging.commitTyping}
                  />
                </Panel>
              </PanelGroup>
            </Panel>
          </PanelGroup>
        ) : layout === "2" ? (
          <>
            <div className="app-shell__main">
              <PanelGroup
                direction="vertical"
                autoSaveId="tagr.layout.rows.v4"
                className="app-shell__workspace"
              >
                <Panel defaultSize={64} minSize={36} className="layout-panel">
                  <PanelGroup
                    direction="horizontal"
                    autoSaveId="tagr.layout.columns.v4"
                    className="dashboard-top"
                  >
                    <Panel defaultSize={64} minSize={42} className="layout-panel">
                      <VideoPanel
                        clip={selectedClip}
                        nextClip={nextClip}
                        previousClip={previousClip}
                        playRef={playRef}
                        playToken={playToken}
                        autoplay={autoplay}
                        onAutoplayChange={setAutoplay}
                        muted={muted}
                        onMutedChange={setMuted}
                        covered={setupOpen || settingsOpen || footage.pickingFolder}
                        setup={tagging.setup}
                        applied={tagging.applied}
                        onPreviousClip={visibleAt > 0 ? () => stepClip(-1) : undefined}
                        onNextClip={
                          visibleAt >= 0 && visibleAt < entries.length - 1
                            ? () => stepClip(1)
                            : undefined
                        }
                        footer={
                          <TagBubbles
                            setup={tagging.setup}
                            tags={tagging.applied}
                            onRemove={tagging.removeAt}
                            renamePulse={renamePulse}
                          />
                        }
                      />
                    </Panel>
                    <ResizeHandle axis="x" />
                    <Panel defaultSize={36} minSize={22} maxSize={50} className="layout-panel">
                      <div className="right-stack">
                        <div className="above-bin">
                          <FootageSelect
                            folderPath={footage.folderPath}
                            loading={footage.loading}
                            error={footage.error}
                            onPickFolder={() => void footage.pickFolder()}
                          />
                          <TaggingSetupPanel
                            session={tagging}
                            onEdit={() => {
                              setSettingsOpen(false);
                              setSetupOpen(true);
                            }}
                          />
                        </div>
                        <ClipList
                          entries={entries}
                          primaryIndex={selectedIndex}
                          selectedIndices={selectedIndices}
                          onSelect={(index, mode) => {
                            footage.selectClip(index, mode);
                            setPlayToken((n) => n + 1);
                          }}
                          view={binView}
                          sort={binSort}
                          onViewChange={setBinView}
                          onSortChange={setBinSort}
                        />
                      </div>
                    </Panel>
                  </PanelGroup>
                </Panel>
                <ResizeHandle axis="y" />
                <Panel defaultSize={36} minSize={22} className="layout-panel">
                  <TaggingPanel
                    setup={tagging.setup}
                    applied={tagging.applied}
                    filenameStem={tagging.filenameStem}
                    filenameExtension={tagging.filenameExtension}
                    filenameEdited={tagging.filenameEdited}
                    targetCount={tagging.targetCount}
                    canTag={tagging.canTag}
                    onFilenameChange={tagging.setFilenameStem}
                    onFilenameReset={tagging.resetFilename}
                    onFilenameSubmit={() => void renameAndNext()}
                    onPick={tagging.pick}
                    onClearCategory={tagging.clearCategory}
                    onClearAll={tagging.clearAll}
                    filenameRef={filenameRef}
                    deleteArmed={deleteArmed}
                    onDelete={() => void requestDelete()}
                    onCancelDelete={() => setDeleteArmed(false)}
                    onUndo={
                      tagging.canUndo || footage.canUndoRename ? () => void undoLast() : undefined
                    }
                    onFilenameBlur={tagging.commitTyping}
                  />
                </Panel>
              </PanelGroup>
            </div>
            <ClipInfoPanel clip={selectedClip} />
          </>
        ) : layout === "3" ? (
          <PanelGroup
            direction="horizontal"
            autoSaveId="tagr.layout3.columns.v5"
            className="app-shell__workspace"
          >
            <Panel defaultSize={56} minSize={32} className="layout-panel">
              <PanelGroup direction="vertical" autoSaveId="tagr.layout3.rows.v5">
                <Panel defaultSize={16} minSize={10} className="layout-panel">
                  <div className="layout3-top">
                    <FootageSelect
                      folderPath={footage.folderPath}
                      loading={footage.loading}
                      error={footage.error}
                      onPickFolder={() => void footage.pickFolder()}
                    />
                    <TaggingSetupPanel
                      session={tagging}
                      onEdit={() => {
                        setSettingsOpen(false);
                        setSetupOpen(true);
                      }}
                    />
                  </div>
                </Panel>
                <ResizeHandle axis="y" />
                <Panel defaultSize={54} minSize={28} className="layout-panel">
                  <VideoPanel
                    clip={selectedClip}
                    nextClip={nextClip}
                    previousClip={previousClip}
                    playRef={playRef}
                    playToken={playToken}
                    autoplay={autoplay}
                    onAutoplayChange={setAutoplay}
                    muted={muted}
                    onMutedChange={setMuted}
                    covered={setupOpen || settingsOpen || footage.pickingFolder}
                    setup={tagging.setup}
                    applied={tagging.applied}
                    onPreviousClip={visibleAt > 0 ? () => stepClip(-1) : undefined}
                    onNextClip={
                      visibleAt >= 0 && visibleAt < entries.length - 1
                        ? () => stepClip(1)
                        : undefined
                    }
                    footer={
                      <TagBubbles
                        setup={tagging.setup}
                        tags={tagging.applied}
                        onRemove={tagging.removeAt}
                        renamePulse={renamePulse}
                      />
                    }
                  />
                </Panel>
                <ResizeHandle axis="y" />
                <Panel defaultSize={30} minSize={16} className="layout-panel">
                  <ClipList
                    entries={entries}
                    primaryIndex={selectedIndex}
                    selectedIndices={selectedIndices}
                    onSelect={(index, mode) => {
                      footage.selectClip(index, mode);
                      setPlayToken((n) => n + 1);
                    }}
                    view={binView}
                    sort={binSort}
                    onViewChange={setBinView}
                    onSortChange={setBinSort}
                  />
                </Panel>
              </PanelGroup>
            </Panel>
            <ResizeHandle axis="x" />
            <Panel defaultSize={30} minSize={18} className="layout-panel">
              <TaggingPanel
                setup={tagging.setup}
                applied={tagging.applied}
                filenameStem={tagging.filenameStem}
                filenameExtension={tagging.filenameExtension}
                filenameEdited={tagging.filenameEdited}
                targetCount={tagging.targetCount}
                canTag={tagging.canTag}
                onFilenameChange={tagging.setFilenameStem}
                onFilenameReset={tagging.resetFilename}
                onFilenameSubmit={() => void renameAndNext()}
                onPick={tagging.pick}
                onClearCategory={tagging.clearCategory}
                onClearAll={tagging.clearAll}
                filenameRef={filenameRef}
                deleteArmed={deleteArmed}
                onDelete={() => void requestDelete()}
                onCancelDelete={() => setDeleteArmed(false)}
                onUndo={
                  tagging.canUndo || footage.canUndoRename ? () => void undoLast() : undefined
                }
                onFilenameBlur={tagging.commitTyping}
              />
            </Panel>
            <ResizeHandle axis="x" />
            <Panel defaultSize={14} minSize={5} maxSize={24} className="layout-panel">
              <ClipInfoPanel clip={selectedClip} />
            </Panel>
          </PanelGroup>
        ) : (
          <PanelGroup
            direction="horizontal"
            autoSaveId="tagr.layout4.columns.v5"
            className="app-shell__workspace"
          >
            <Panel defaultSize={86} minSize={50} className="layout-panel">
              <PanelGroup direction="vertical" autoSaveId="tagr.layout4.rows.v5">
                <Panel defaultSize={58} minSize={30} className="layout-panel">
                  <PanelGroup direction="horizontal" autoSaveId="tagr.layout4.top.v5">
                    <Panel defaultSize={68} minSize={36} className="layout-panel">
                      <VideoPanel
                        clip={selectedClip}
                        nextClip={nextClip}
                        previousClip={previousClip}
                        playRef={playRef}
                        playToken={playToken}
                        autoplay={autoplay}
                        onAutoplayChange={setAutoplay}
                        muted={muted}
                        onMutedChange={setMuted}
                        covered={setupOpen || settingsOpen || footage.pickingFolder}
                        setup={tagging.setup}
                        applied={tagging.applied}
                        onPreviousClip={visibleAt > 0 ? () => stepClip(-1) : undefined}
                        onNextClip={
                          visibleAt >= 0 && visibleAt < entries.length - 1
                            ? () => stepClip(1)
                            : undefined
                        }
                        footer={
                          <TagBubbles
                            setup={tagging.setup}
                            tags={tagging.applied}
                            onRemove={tagging.removeAt}
                            renamePulse={renamePulse}
                          />
                        }
                      />
                    </Panel>
                    <ResizeHandle axis="x" />
                    <Panel defaultSize={32} minSize={18} className="layout-panel">
                      <PanelGroup direction="vertical" autoSaveId="tagr.layout4.side.v5">
                        <Panel defaultSize={42} minSize={18} className="layout-panel">
                          <FootageSelect
                            folderPath={footage.folderPath}
                            loading={footage.loading}
                            error={footage.error}
                            onPickFolder={() => void footage.pickFolder()}
                          />
                        </Panel>
                        <ResizeHandle axis="y" />
                        <Panel defaultSize={58} minSize={18} className="layout-panel">
                          <TaggingSetupPanel
                            session={tagging}
                            onEdit={() => {
                              setSettingsOpen(false);
                              setSetupOpen(true);
                            }}
                          />
                        </Panel>
                      </PanelGroup>
                    </Panel>
                  </PanelGroup>
                </Panel>
                <ResizeHandle axis="y" />
                <Panel defaultSize={22} minSize={12} className="layout-panel">
                  <ClipList
                    entries={entries}
                    primaryIndex={selectedIndex}
                    selectedIndices={selectedIndices}
                    onSelect={(index, mode) => {
                      footage.selectClip(index, mode);
                      setPlayToken((n) => n + 1);
                    }}
                    view={binView}
                    sort={binSort}
                    onViewChange={setBinView}
                    onSortChange={setBinSort}
                  />
                </Panel>
                <ResizeHandle axis="y" />
                <Panel defaultSize={20} minSize={14} className="layout-panel">
                  <TaggingPanel
                    setup={tagging.setup}
                    applied={tagging.applied}
                    filenameStem={tagging.filenameStem}
                    filenameExtension={tagging.filenameExtension}
                    filenameEdited={tagging.filenameEdited}
                    targetCount={tagging.targetCount}
                    canTag={tagging.canTag}
                    onFilenameChange={tagging.setFilenameStem}
                    onFilenameReset={tagging.resetFilename}
                    onFilenameSubmit={() => void renameAndNext()}
                    onPick={tagging.pick}
                    onClearCategory={tagging.clearCategory}
                    onClearAll={tagging.clearAll}
                    filenameRef={filenameRef}
                    deleteArmed={deleteArmed}
                    onDelete={() => void requestDelete()}
                    onCancelDelete={() => setDeleteArmed(false)}
                    onUndo={
                      tagging.canUndo || footage.canUndoRename ? () => void undoLast() : undefined
                    }
                    onFilenameBlur={tagging.commitTyping}
                  />
                </Panel>
              </PanelGroup>
            </Panel>
            <ResizeHandle axis="x" />
            <Panel defaultSize={14} minSize={5} maxSize={24} className="layout-panel">
              <ClipInfoPanel clip={selectedClip} />
            </Panel>
          </PanelGroup>
        )}
      </div>
    </>
  );
}
