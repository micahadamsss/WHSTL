import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import * as ScrollArea from "@radix-ui/react-scroll-area";
import type { ClipFile } from "../types/clip";
import type { SelectMode } from "../hooks/useFootageSession";
import type { BinEntry, BinSort, BinView } from "../lib/bin";
import { cachedThumbnail, requestThumbnail } from "../lib/thumbnails";
import { GlassPanel } from "./GlassPanel";
import "./clip-list.css";

const PREVIEW_KEY = "tagr.binPreview";

function storedPreview(): number {
  const saved = Number(localStorage.getItem(PREVIEW_KEY));
  return Number.isFinite(saved) && saved >= 0.7 && saved <= 2 ? saved : 1;
}

type ClipListProps = {
  entries: BinEntry[];
  primaryIndex: number | null;
  selectedIndices: number[];
  onSelect: (index: number, mode: SelectMode) => void;
  view: BinView;
  sort: BinSort;
  onViewChange: (view: BinView) => void;
  onSortChange: (sort: BinSort) => void;
};

function selectMode(event: MouseEvent<HTMLButtonElement>): SelectMode {
  if (event.shiftKey) return "range";
  if (event.metaKey || event.ctrlKey) return "toggle";
  return "single";
}

export function ClipList({
  entries,
  primaryIndex,
  selectedIndices,
  onSelect,
  view,
  sort,
  onViewChange,
  onSortChange,
}: ClipListProps) {
  const selected = new Set(selectedIndices);
  const count = entries.length;
  const [preview, setPreview] = useState(storedPreview);
  const [sortMenu, setSortMenu] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    localStorage.setItem(PREVIEW_KEY, String(preview));
  }, [preview]);
  useEffect(() => {
    if (!sortMenu) return;
    const onPointer = (event: PointerEvent) => {
      if (!sortMenuRef.current?.contains(event.target as Node)) setSortMenu(false);
    };
    window.addEventListener("pointerdown", onPointer);
    return () => window.removeEventListener("pointerdown", onPointer);
  }, [sortMenu]);
  const countLabel =
    count === 0
      ? "No clips"
      : selected.size > 1
        ? `${selected.size} of ${count} selected`
        : count === 1
          ? "1 clip"
          : `${count} clips`;

  return (
    <GlassPanel
      className="clip-list-shell"
      style={{ flex: 1, minHeight: 0, "--clip-scale": preview } as CSSProperties}
    >
      <div className="clip-list__header">
        <div className="clip-list__title">
          <span className="section-label">Clip bin</span>
          <span className="section-label clip-list__dash" aria-hidden>
            -
          </span>
          <span className="section-label clip-list__count">{countLabel}</span>
        </div>
        <div className="clip-list__meta">
          <div className="clip-bin__tools">
            <div className="clip-bin__size">
              <input
                className="clip-bin__size-range"
                type="range"
                min={0.7}
                max={2}
                step={0.05}
                value={preview}
                aria-label="Preview size"
                title="Preview size"
                style={{ "--fill": `${((preview - 0.7) / 1.3) * 100}%` } as CSSProperties}
                onChange={(event) => setPreview(Number(event.target.value))}
              />
            </div>
            <div className="clip-bin__views" role="group" aria-label="Clip bin view">
              <button
                type="button"
                className={view === "list" ? "clip-bin__view clip-bin__view--on" : "clip-bin__view"}
                aria-pressed={view === "list"}
                aria-label="List"
                onClick={() => onViewChange("list")}
              >
                <ListIcon />
              </button>
              <button
                type="button"
                className={view === "gallery" ? "clip-bin__view clip-bin__view--on" : "clip-bin__view"}
                aria-pressed={view === "gallery"}
                aria-label="Gallery"
                onClick={() => onViewChange("gallery")}
              >
                <GalleryIcon />
              </button>
            </div>
            <div className="clip-bin__sort" ref={sortMenuRef}>
              <div className="clip-bin__sort-pill" role="group" aria-label="Organize clips">
                <button
                  type="button"
                  className={
                    sort === "created"
                      ? "clip-bin__sort-choice clip-bin__sort-choice--on"
                      : "clip-bin__sort-choice"
                  }
                  aria-pressed={sort === "created"}
                  onClick={() => onSortChange("created")}
                >
                  Date
                </button>
                <button
                  type="button"
                  className={
                    sort === "name"
                      ? "clip-bin__sort-choice clip-bin__sort-choice--on"
                      : "clip-bin__sort-choice"
                  }
                  aria-pressed={sort === "name"}
                  onClick={() => onSortChange("name")}
                >
                  Name
                </button>
              </div>
              <button
                type="button"
                className="clip-bin__sort-more"
                aria-label="More organize options"
                aria-expanded={sortMenu}
                onClick={() => setSortMenu((open) => !open)}
              >
                <svg viewBox="0 0 12 12" aria-hidden>
                  <path d="M2.2 4.2 6 8l3.8-3.8" />
                </svg>
              </button>
              {sortMenu && (
                <div className="clip-bin__sort-menu" role="menu">
                  {(
                    [
                      ["none", "None"],
                      ["tags", "Tags"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="menuitem"
                      className={
                        sort === value
                          ? "clip-bin__sort-menu-item clip-bin__sort-menu-item--on"
                          : "clip-bin__sort-menu-item"
                      }
                      onClick={() => {
                        onSortChange(value);
                        setSortMenu(false);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <ScrollArea.Root className="clip-list__scroll-root" type="hover">
        <ScrollArea.Viewport className="clip-list__viewport">
          {count === 0 ? (
            <p className="clip-list__empty">Choose a folder to populate the bin.</p>
          ) : (
            <div className={view === "gallery" ? "clip-list clip-list--gallery" : "clip-list"}>
              {entries.map(({ clip, index }) => (
                <ClipRow
                  key={clip.path}
                  clip={clip}
                  gallery={view === "gallery"}
                  selected={selected.has(index)}
                  primary={primaryIndex === index}
                  onSelect={(event) => onSelect(index, selectMode(event))}
                />
              ))}
            </div>
          )}
        </ScrollArea.Viewport>
        <ScrollArea.Scrollbar className="clip-list__scrollbar" orientation="vertical">
          <ScrollArea.Thumb className="clip-list__scroll-thumb" />
        </ScrollArea.Scrollbar>
      </ScrollArea.Root>
    </GlassPanel>
  );
}

function ClipRow({
  clip,
  gallery,
  selected,
  primary,
  onSelect,
}: {
  clip: ClipFile;
  gallery: boolean;
  selected: boolean;
  primary: boolean;
  onSelect: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const rowRef = useRef<HTMLButtonElement>(null);
  const [thumb, setThumb] = useState(() => cachedThumbnail(clip.path));

  useEffect(() => {
    if (primary) rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [primary]);

  useEffect(() => {
    if (thumb !== undefined || !rowRef.current) return;
    let cancelled = false;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void requestThumbnail(clip.path).then((url) => {
        if (!cancelled) setThumb(url);
      });
    });
    observer.observe(rowRef.current);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [clip.path, thumb]);

  return (
    <button
      ref={rowRef}
      type="button"
      className={[
        "clip-row",
        gallery && "clip-row--tile",
        selected && "clip-row--selected",
        primary && "clip-row--primary",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-pressed={selected}
      title={clip.name}
      onClick={onSelect}
    >
      <span className="clip-row__thumb">
        {thumb && <img src={thumb} alt="" draggable={false} />}
      </span>
      <span className="clip-row__name">{clip.name}</span>
    </button>
  );
}

function ListIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="M2 4h12M2 8h12M2 12h12" />
    </svg>
  );
}

function GalleryIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <rect x="2" y="2" width="5" height="5" rx="1" />
      <rect x="9" y="2" width="5" height="5" rx="1" />
      <rect x="2" y="9" width="5" height="5" rx="1" />
      <rect x="9" y="9" width="5" height="5" rx="1" />
    </svg>
  );
}
