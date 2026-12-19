import { invoke } from "@tauri-apps/api/core";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { formatBytes, type ClipFile } from "../types/clip";
import { isTauri } from "../lib/tauriEnv";
import "./clip-info.css";

type ClipInfo = {
  name: string;
  folder: string;
  sizeBytes: number;
  modifiedMs: number | null;
  createdMs: number | null;
  recorded: string | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  videoCodec: string | null;
  videoProfile: string | null;
  pixelFormat: string | null;
  bitRate: number | null;
  timecode: string | null;
  audioCodec: string | null;
  audioChannels: number | null;
  sampleRate: number | null;
  cameraMake: string | null;
  cameraModel: string | null;
  lens: string | null;
  gamma: string | null;
  colorPrimaries: string | null;
  encoder: string | null;
};

type Section = { title: string; rows: [string, string | null | undefined][] };

const cache = new Map<string, Promise<ClipInfo>>();

function loadInfo(path: string): Promise<ClipInfo> {
  let request = cache.get(path);
  if (!request) {
    request = invoke<ClipInfo>("clip_info", { path });
    request.catch(() => cache.delete(path));
    cache.set(path, request);
  }
  return request;
}

const CODEC_NAMES: Record<string, string> = {
  h264: "H.264",
  hevc: "HEVC (H.265)",
  prores: "Apple ProRes",
  av1: "AV1",
  vp9: "VP9",
  mpeg4: "MPEG-4",
  aac: "AAC",
  mp3: "MP3",
  ac3: "Dolby Digital",
  opus: "Opus",
};

function codecName(codec: string | null, profile?: string | null): string | null {
  if (!codec) return null;
  const pcm = /^pcm_[su](\d+)/.exec(codec);
  const name = pcm ? `PCM ${pcm[1]}-bit` : (CODEC_NAMES[codec] ?? codec.toUpperCase());
  return profile ? `${name} · ${profile}` : name;
}

function colorFormat(pixelFormat: string | null): string | null {
  if (!pixelFormat) return null;
  const chroma = /(4[24][024])/.exec(pixelFormat)?.[1];
  const depth = /p(\d{2})/.exec(pixelFormat)?.[1] ?? "8";
  if (!chroma) return pixelFormat;
  return `${chroma[0]}:${chroma[1]}:${chroma[2]} · ${depth}-bit`;
}

function prettyTag(value: string | null): string | null {
  if (!value) return null;
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("-");
}

function formatDate(value: number | string | null): string | null {
  if (value === null || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDuration(seconds: number | null): string | null {
  if (!seconds || seconds <= 0) return null;
  const whole = Math.round(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

function formatRate(bitsPerSecond: number | null): string | null {
  if (!bitsPerSecond) return null;
  return bitsPerSecond >= 1_000_000
    ? `${(bitsPerSecond / 1_000_000).toFixed(1)} Mb/s`
    : `${Math.round(bitsPerSecond / 1000)} kb/s`;
}

function sections(info: ClipInfo): Section[] {
  const extension = info.name.includes(".") ? info.name.split(".").pop()!.toUpperCase() : "";
  const camera = [info.cameraMake, info.cameraModel].filter(Boolean).join(" ");
  return [
    {
      title: "General",
      rows: [
        ["Name", info.name],
        ["Kind", extension ? `Movie (${extension})` : "Movie"],
        ["Size", formatBytes(info.sizeBytes)],
        ["Recorded", formatDate(info.recorded)],
        ["Modified", formatDate(info.modifiedMs)],
        ["Where", info.folder],
      ],
    },
    {
      title: "Video",
      rows: [
        ["Dimensions", info.width && info.height ? `${info.width} × ${info.height}` : null],
        ["Frame rate", info.frameRate ? `${info.frameRate.toFixed(2)} fps` : null],
        ["Duration", formatDuration(info.duration)],
        ["Codec", codecName(info.videoCodec, info.videoProfile)],
        ["Color", colorFormat(info.pixelFormat)],
        ["Data rate", formatRate(info.bitRate)],
        ["Timecode", info.timecode],
      ],
    },
    {
      title: "Audio",
      rows: [
        ["Codec", codecName(info.audioCodec)],
        ["Channels", info.audioChannels ? String(info.audioChannels) : null],
        ["Sample rate", info.sampleRate ? `${(info.sampleRate / 1000).toFixed(1)} kHz` : null],
      ],
    },
    {
      title: "Camera",
      rows: [
        ["Camera", camera || null],
        ["Lens", info.lens],
        ["Gamma", prettyTag(info.gamma)],
        ["Color space", prettyTag(info.colorPrimaries)],
        ["Encoder", info.encoder],
      ],
    },
  ];
}

function placePopup(): CSSProperties {
  const margin = 12;
  const gap = 10;
  const width = 300;
  const height = Math.min(680, window.innerHeight - margin * 2);
  const panel = document.querySelector(".video-panel")?.getBoundingClientRect();
  let left = Math.max(margin, window.innerWidth - width - margin);
  if (panel) {
    const rightSlot = panel.right + gap;
    const leftSlot = panel.left - gap - width;
    const fitsRight = rightSlot + width <= window.innerWidth - margin;
    const fitsLeft = leftSlot >= margin;
    if (fitsRight) left = rightSlot;
    else if (fitsLeft) left = leftSlot;
    else if (window.innerWidth - panel.right < panel.left) left = margin;
  }
  const top = Math.max(
    margin,
    Math.min(panel?.top ?? margin, window.innerHeight - height - margin),
  );
  return { top, left, width, height };
}

export function ClipInfoPopup({
  clip,
  open,
  onClose,
  ignoreRef,
}: {
  clip: ClipFile | null;
  open: boolean;
  onClose: () => void;
  ignoreRef: RefObject<HTMLElement | null>;
}) {
  const [info, setInfo] = useState<ClipInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const popupRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => setStyle(placePopup());
    place();
    window.addEventListener("resize", place);
    const panel = document.querySelector(".video-panel");
    const observer = panel ? new ResizeObserver(place) : null;
    if (panel && observer) observer.observe(panel);
    return () => {
      window.removeEventListener("resize", place);
      observer?.disconnect();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popupRef.current?.contains(target)) return;
      if (ignoreRef.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    const timer = window.setTimeout(() => window.addEventListener("pointerdown", onPointer), 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [open, onClose, ignoreRef]);

  useEffect(() => {
    setInfo(null);
    setFailed(false);
    if (!clip || !open || !isTauri()) return;
    let cancelled = false;
    loadInfo(clip.path).then(
      (result) => !cancelled && setInfo(result),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [clip, open]);

  const visible = info
    ? sections(info)
        .map((section) => ({ ...section, rows: section.rows.filter(([, value]) => value) }))
        .filter((section) => section.rows.length > 0)
    : [];

  if (!open) return null;

  return createPortal(
    <div ref={popupRef} className="clip-info-popup" role="region" aria-label="Clip info" style={style}>
      <div className="clip-info-popup__head">
        <span className="section-label">Clip info</span>
        <button type="button" className="clip-info-popup__close" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="clip-info__body">
        {!clip ? (
          <p className="clip-info__empty">Select a clip to see its details.</p>
        ) : !isTauri() ? (
          <p className="clip-info__empty">Clip details load in the desktop app.</p>
        ) : failed ? (
          <p className="clip-info__empty">Couldn’t read this clip’s details.</p>
        ) : !info ? (
          <p className="clip-info__empty">Reading clip…</p>
        ) : (
          visible.map((section) => (
            <section key={section.title} className="clip-info__section">
              <h4 className="clip-info__title">{section.title}</h4>
              <dl className="clip-info__rows">
                {section.rows.map(([label, value]) => (
                  <div key={label} className="clip-info__row">
                    <dt>{label}</dt>
                    <dd title={value ?? undefined}>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))
        )}
      </div>
    </div>,
    document.body,
  );
}
