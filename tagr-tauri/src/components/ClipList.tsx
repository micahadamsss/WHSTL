import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import * as ScrollArea from "@radix-ui/react-scroll-area";
import type { ClipFile } from "../types/clip";
import type { SelectMode } from "../hooks/useFootageSession";
import type { BinEntry, BinSort, BinView } from "../lib/bin";
import { useProxyMarks, type ProxyMark } from "../lib/previews";
import { cachedThumbnail, requestThumbnail } from "../lib/thumbnails";
import { GlassPanel } from "./GlassPanel";
import { GlassSelect } from "./GlassSelect";
import { ProxyDonut } from "./ProxyDonut";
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
  proxyActive?: boolean;
  proxyProgress?: number;
  /** The checkmark only shows when every clip actually got a playback file. */
  proxyReady?: boolean;
  /** Camera files that AVFoundation and ffmpeg both failed to open. */
  unplayable?: string[];
};

function ProxyStatus({
  active,
  progress,
  ready,
}: {
  active: boolean;
  progress: number;
  ready: boolean;
}) {
  const [phase, setPhase] = useState<"hidden" | "run" | "done" | "leave">("hidden");
  const sawWork = useRef(false);

  useEffect(() => {
    if (active) {
      sawWork.current = true;
      setPhase("run");
      return;
    }
    if (!sawWork.current) return;
    if (!ready) {
      setPhase("hidden");
      sawWork.current = false;
      return;
    }
    setPhase("done");
    const leave = window.setTimeout(() => setPhase("leave"), 900);
    const hide = window.setTimeout(() => {
      setPhase("hidden");
      sawWork.current = false;
    }, 1400);
    return () => {
      window.clearTimeout(leave);
      window.clearTimeout(hide);
    };
  }, [active, ready]);

  if (phase === "hidden") return null;
  const done = phase === "done" || phase === "leave";

  return (
    <span className={phase === "leave" ? "proxy-status proxy-status--done proxy-status--leave" : done ? "proxy-status proxy-status--done" : "proxy-status"}>
      <ProxyDonut progress={done ? 1 : progress} />
      <span className="proxy-status__label">
        <span>building proxies</span>
        <span>Proxies ready</span>
      </span>
      <span className="proxy-status__mark" aria-hidden>
        <span className="proxy-dots">
          <span />
          <span />
          <span />
        </span>
        <svg className="proxy-check" viewBox="0 0 16 16">
          <path d="M3.5 8.2 6.4 11.2 12.5 4.8" />
        </svg>
      </span>
    </span>
  );
}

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
  proxyActive = false,
  proxyProgress = 0,
  proxyReady = false,
  unplayable = [],
}: ClipListProps) {
  const selected = new Set(selectedIndices);
  const blocked = new Set(unplayable);
  const marks = useProxyMarks(
    entries.map((entry) => entry.clip.path),
    proxyActive,
  );
  const count = entries.length;
  const [preview, setPreview] = useState(storedPreview);
  useEffect(() => {
    localStorage.setItem(PREVIEW_KEY, String(preview));
  }, [preview]);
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
          <ProxyStatus active={proxyActive} progress={proxyProgress} ready={proxyReady} />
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
            <div className="clip-bin__sort">
              <GlassSelect
                ariaLabel="Organize clips"
                value={sort}
                options={[
                  { value: "none", label: "None" },
                  { value: "name", label: "Name" },
                  { value: "created", label: "Time created" },
                  { value: "tags", label: "Tags" },
                ]}
                onValueChange={(value) => onSortChange(value as BinSort)}
              />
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
                  blocked={blocked.has(clip.path)}
                  mark={marks.get(clip.path)}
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

function markLabel(mark: ProxyMark | undefined, blocked: boolean): string | null {
  if (blocked || mark === "failed") return "No proxy";
  if (mark === "original") return "Original";
  return null;
}

function ClipProxyDonut({ mark }: { mark?: ProxyMark }) {
  const [phase, setPhase] = useState<"off" | "run" | "done" | "leave">("off");
  const sawBuilding = useRef(false);

  useEffect(() => {
    if (mark === "building") {
      // A clip that is already on disk is marked ready a moment later. Wait so
      // that handoff does not flash a donut. A real encode stays building.
      const show = window.setTimeout(() => {
        sawBuilding.current = true;
        setPhase("run");
      }, 250);
      return () => window.clearTimeout(show);
    }
    if (mark === "ready" && sawBuilding.current) {
      setPhase("done");
      const leave = window.setTimeout(() => setPhase("leave"), 720);
      const hide = window.setTimeout(() => {
        sawBuilding.current = false;
        setPhase("off");
      }, 1100);
      return () => {
        window.clearTimeout(leave);
        window.clearTimeout(hide);
      };
    }
    sawBuilding.current = false;
    setPhase("off");
  }, [mark]);

  if (phase === "off") return null;
  const done = phase === "done" || phase === "leave";
  return (
    <span
      className={
        phase === "leave"
          ? "clip-proxy clip-proxy--done clip-proxy--leave"
          : done
            ? "clip-proxy clip-proxy--done"
            : "clip-proxy"
      }
      aria-hidden
    >
      <svg className="clip-proxy__ring" viewBox="0 0 16 16">
        <circle cx="8" cy="8" r="5.5" />
        <circle className="clip-proxy__arc" cx="8" cy="8" r="5.5" />
      </svg>
      <svg className="clip-proxy__check" viewBox="0 0 16 16">
        <path d="M3.5 8.2 6.4 11.2 12.5 4.8" />
      </svg>
    </span>
  );
}

function ClipRow({
  clip,
  gallery,
  selected,
  primary,
  blocked,
  mark,
  onSelect,
}: {
  clip: ClipFile;
  gallery: boolean;
  selected: boolean;
  primary: boolean;
  blocked: boolean;
  mark?: ProxyMark;
  onSelect: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const rowRef = useRef<HTMLButtonElement>(null);
  const [thumb, setThumb] = useState(() => cachedThumbnail(clip.path));
  const label = markLabel(mark, blocked);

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
      title={
        blocked || mark === "failed"
          ? `${clip.name} — couldn't open or build a proxy`
          : mark === "original"
            ? `${clip.name} — plays the original`
            : clip.name
      }
      onClick={onSelect}
    >
      <span className="clip-row__thumb">
        {thumb && <img src={thumb} alt="" draggable={false} />}
        <ClipProxyDonut mark={blocked ? "failed" : mark} />
      </span>
      <span className="clip-row__name">{clip.name}</span>
      {label && (
        <span
          className={["clip-row__note", mark === "original" && "clip-row__note--original"]
            .filter(Boolean)
            .join(" ")}
        >
          {label}
        </span>
      )}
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
