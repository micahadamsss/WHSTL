import { useEffect, useRef, type CSSProperties, type Ref, type UIEvent } from "react";
import { GlassPanel } from "./GlassPanel";
import { TagChip } from "./TagChip";
import { displayHotkey } from "../tagging/hotkeys";
import {
  customCaret,
  hotkeyFor,
  normalizeTypedStem,
  orderedCategories,
  type AppliedTag,
  type CategoryId,
  type TagSetup,
} from "../tagging/model";
import "./tagging.css";

type TaggingPanelProps = {
  setup: TagSetup;
  applied: AppliedTag[];
  filenameStem: string;
  filenameExtension: string;
  filenameEdited: boolean;
  targetCount: number;
  canTag: boolean;
  onFilenameChange: (stem: string) => void;
  onFilenameReset: () => void;
  onFilenameSubmit: () => void;
  onPick: (category: CategoryId, value: string) => void;
  onClearCategory: (category: CategoryId) => void;
  onClearAll: () => void;
  filenameRef: Ref<HTMLInputElement>;
  deleteArmed: boolean;
  onDelete: () => void;
  onCancelDelete: () => void;
  onUndo?: () => void;
  onFilenameBlur: () => void;
};

export function TaggingPanel({
  setup,
  applied,
  filenameStem,
  filenameExtension,
  filenameEdited,
  targetCount,
  canTag,
  onFilenameChange,
  onFilenameReset,
  onFilenameSubmit,
  onPick,
  onClearCategory,
  onClearAll,
  filenameRef,
  deleteArmed,
  onDelete,
  onCancelDelete,
  onUndo,
  onFilenameBlur,
}: TaggingPanelProps) {
  const countOf = (category: CategoryId, value: string) =>
    applied.filter((tag) => tag.category === category && tag.value === value).length;

  const scrollTimer = useRef(0);
  const onPanelScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    el.classList.add("is-scrolling");
    window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => el.classList.remove("is-scrolling"), 700);
  };

  useEffect(() => () => window.clearTimeout(scrollTimer.current), []);

  useEffect(() => {
    const input = filenameRef && typeof filenameRef !== "function" ? filenameRef.current : null;
    if (!input) return;
    const pin = () => {
      input.scrollLeft = input.scrollWidth;
    };
    pin();
    const frame = requestAnimationFrame(pin);
    return () => cancelAnimationFrame(frame);
  }, [filenameStem, filenameRef]);

  if (!canTag) {
    return (
      <GlassPanel className="tagging-panel">
        <span className="section-label">Working filename</span>
        <p className="tagging-panel__idle">Select a clip to tag it.</p>
      </GlassPanel>
    );
  }

  return (
    <GlassPanel className="tagging-panel">
      <div className="tagging-panel__head">
        <span className="section-label">
          Working filename
          {targetCount > 1 && (
            <span className="tagging-panel__group"> · renaming {targetCount} clips</span>
          )}
        </span>
      </div>
      <form
        className={
          filenameEdited
            ? "tagging-panel__filename tagging-panel__filename--edited"
            : "tagging-panel__filename"
        }
        onSubmit={(event) => {
          event.preventDefault();
          onFilenameSubmit();
        }}
      >
        <div className="tagging-panel__filename-row">
        <input
          ref={filenameRef}
          className="tagging-panel__filename-input"
          value={filenameStem}
          spellCheck={false}
          aria-label="Working filename"
          onBlur={onFilenameBlur}
          onKeyDown={(event) => {
            if (event.key === " " || event.code === "Space") event.stopPropagation();
            // Enter renames and moves on. Keep this field focused so the next clip
            // is ready to type into, instead of the button taking the keyboard.
            if (event.key === "Enter") {
              event.preventDefault();
              onFilenameSubmit();
            }
          }}
          onChange={(event) => {
            const input = event.target;
            const next = normalizeTypedStem(input.value, setup, applied);
            onFilenameChange(next);
            if (next !== input.value && filenameRef && typeof filenameRef !== "function") {
              const caret = customCaret(next, setup, applied);
              requestAnimationFrame(() => {
                const field = filenameRef.current;
                if (!field) return;
                field.setSelectionRange(caret, caret);
                field.scrollLeft = field.scrollWidth;
              });
            }
          }}
        />
        <span className="tagging-panel__filename-ext">{filenameExtension}</span>
        </div>
        <button
          type="submit"
          className="tagging-panel__enter"
          disabled={!canTag}
          title="Rename and go to the next clip"
        >
          ↵ rename
        </button>
      </form>
      <div className="tagging-panel__scroll" onScroll={onPanelScroll}>
        <div className="tagging-panel__tools">
          <TagChip
            color="#c8ccd6"
            className="tagging-panel__action"
            disabled={!canTag || !filenameEdited}
            onClick={onFilenameReset}
            title="Reset the filename to the tags"
          >
            Reset
          </TagChip>
          <TagChip
            color="#c8ccd6"
            className="tagging-panel__action"
            disabled={!canTag || (applied.length === 0 && !filenameEdited)}
            onClick={onClearAll}
            title="Clear every tag and custom text on this clip"
          >
            Clear all
          </TagChip>
          <TagChip
            color="#f5c65d"
            disabled={!onUndo}
            onClick={() => onUndo?.()}
            title="Undo the last tag, rename, custom text, or deleted clip (⌘Z)"
          >
            Undo
            <kbd className="tag-choice__key">⌘Z</kbd>
          </TagChip>
          {deleteArmed && (
            <TagChip color="#c8ccd6" onClick={onCancelDelete} title="Cancel delete (Esc)">
              Cancel
              <kbd className="tag-choice__key">Esc</kbd>
            </TagChip>
          )}
          <TagChip
            color="#fda4af"
            selected={deleteArmed}
            disabled={!canTag}
            className={deleteArmed ? "tagging-panel__delete--armed" : undefined}
            onClick={onDelete}
            title="Delete the selected clip"
          >
            {deleteArmed
              ? targetCount > 1
                ? `Delete ${targetCount} files`
                : "Delete file"
              : targetCount > 1
                ? `Delete ${targetCount} clips`
                : "Delete clip"}
            <kbd className="tag-choice__key">⌫</kbd>
          </TagChip>
        </div>
        {orderedCategories(setup).map((category) => (
          <section
            key={category.id}
            className="tag-category"
            style={{ "--tag-color": category.color } as CSSProperties}
          >
            <div className="tag-category__head">
              <span className="tag-category__title">
                <span className="tag-category__dot" aria-hidden />
                {category.label}
              </span>
              <button
                type="button"
                className="tag-category__clear"
                disabled={!canTag || !applied.some((tag) => tag.category === category.id)}
                onClick={() => onClearCategory(category.id)}
              >
                Clear
              </button>
            </div>
            <div className="tag-category__grid">
              {category.values.length === 0 ? (
                <span className="tag-bubbles__empty">Add values in Tagging setup</span>
              ) : (
                category.values.map((value) => {
                  const key = hotkeyFor(setup, category.id, value);
                  const count = countOf(category.id, value);
                  return (
                    <TagChip
                      key={value}
                      selected={count > 0}
                      disabled={!canTag}
                      onClick={() => onPick(category.id, value)}
                    >
                      {value}
                      {count > 1 && <span className="tag-choice__count">{count}</span>}
                      {key && <kbd className="tag-choice__key">{displayHotkey(key)}</kbd>}
                    </TagChip>
                  );
                })
              )}
            </div>
          </section>
        ))}
      </div>
    </GlassPanel>
  );
}
