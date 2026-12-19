import { Box, Flex, Text } from "@radix-ui/themes";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { findCategory, orderedTags, type AppliedTag, type TagSetup } from "../tagging/model";
import type { ClipFile } from "../types/clip";
import { ClipInfoPopup } from "./ClipInfoPanel";
import { GlassPanel } from "./GlassPanel";
import {
  FastForwardIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  RewindIcon,
} from "./TransportIcons";
import { useProxyPlayback } from "../lib/proxyPlayback";
import { isTauri } from "../lib/tauriEnv";
import { cachedThumbnail, requestThumbnail } from "../lib/thumbnails";
import "./video-panel.css";

type VideoPanelProps = {
  clip: ClipFile | null;
  nextClip?: ClipFile | null;
  previousClip?: ClipFile | null;
  onPreviousClip?: () => void;
  onNextClip?: () => void;
  /** Rendered under the transport controls. */
  footer?: ReactNode;
  /** Space bar calls this while the filename isn't being edited. */
  playRef?: MutableRefObject<(() => void) | null>;
  /** Bumped when a clip row is clicked, including a click on the clip already selected. */
  playToken?: number;
  autoplay?: boolean;
  onAutoplayChange?: (next: boolean) => void;
  muted?: boolean;
  onMutedChange?: (next: boolean) => void;
  /** A dialog is over the picture, so the native player has to step aside. */
  covered?: boolean;
  setup?: TagSetup;
  applied?: AppliedTag[];
};

type PlayerState = {
  path: string;
  time: number;
  duration: number;
  playing: boolean;
  ready: boolean;
  failed: boolean;
  usingProxy?: boolean;
};

const SHUTTLE_SPEEDS = [2, 4, 8];

/** Survives a reload so the native picture can ignore frames from the previous page. */
const FRAME_GENERATION = Date.now();
let frameSeq = 0;

function nextFrameSeq() {
  frameSeq += 1;
  return frameSeq;
}

function overlapArea(
  picture: { x: number; y: number; width: number; height: number },
  clip: { x: number; y: number; w: number; h: number },
) {
  const left = Math.max(picture.x, clip.x);
  const top = Math.max(picture.y, clip.y);
  const right = Math.min(picture.x + picture.width, clip.x + clip.w);
  const bottom = Math.min(picture.y + picture.height, clip.y + clip.h);
  return Math.max(0, right - left) * Math.max(0, bottom - top);
}

function picturePayload(node: HTMLElement, visible: boolean, cover?: DOMRect | null) {
  const rect = node.getBoundingClientRect();
  // The stage is wider than the picture. Fit a 16:9 frame inside it so the
  // native window covers the picture and the panel shows around it.
  const aspect = 16 / 9;
  let width = rect.width;
  let height = width / aspect;
  if (height > rect.height) {
    height = rect.height;
    width = height * aspect;
  }
  const picture = {
    x: rect.left + (rect.width - width) / 2,
    y: rect.top + (rect.height - height) / 2,
    width,
    height,
  };
  let clipX = rect.left;
  let clipY = rect.top;
  let clipWidth = rect.width;
  let clipHeight = rect.height;
  if (cover) {
    const gap = 8;
    const overlaps =
      cover.left < picture.x + picture.width &&
      cover.right > picture.x &&
      cover.top < picture.y + picture.height &&
      cover.bottom > picture.y;
    if (overlaps) {
      const candidates = [
        { x: rect.left, y: rect.top, w: rect.width, h: cover.top - gap - rect.top },
        { x: rect.left, y: rect.top, w: cover.left - gap - rect.left, h: rect.height },
        {
          x: rect.left,
          y: cover.bottom + gap,
          w: rect.width,
          h: rect.bottom - (cover.bottom + gap),
        },
        {
          x: cover.right + gap,
          y: rect.top,
          w: rect.right - (cover.right + gap),
          h: rect.height,
        },
      ].filter((candidate) => candidate.w > 2 && candidate.h > 2);
      let best = candidates[0];
      let bestArea = -1;
      for (const candidate of candidates) {
        const area = overlapArea(picture, candidate);
        if (area > bestArea) {
          bestArea = area;
          best = candidate;
        }
      }
      if (best) {
        clipX = best.x;
        clipY = best.y;
        clipWidth = best.w;
        clipHeight = best.h;
      }
    }
  }
  return {
    ...picture,
    visible,
    clipX,
    clipY,
    clipWidth,
    clipHeight,
    generation: FRAME_GENERATION,
    seq: nextFrameSeq(),
  };
}

function useDialogOpen() {
  const [open, setOpen] = useState(
    () => typeof document !== "undefined" && document.querySelector('[role="dialog"], .setup-dialog') !== null,
  );

  useEffect(() => {
    const sync = () => {
      setOpen(document.querySelector('[role="dialog"], .setup-dialog') !== null);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return open;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function nextShuttle(current: number): number {
  const index = SHUTTLE_SPEEDS.indexOf(Math.abs(current));
  return SHUTTLE_SPEEDS[(index + 1) % SHUTTLE_SPEEDS.length];
}

export function VideoPanel({
  clip,
  nextClip,
  onPreviousClip,
  onNextClip,
  footer,
  playRef,
  playToken = 0,
  autoplay = true,
  onAutoplayChange,
  muted = false,
  onMutedChange,
  covered = false,
  setup,
  applied = [],
}: VideoPanelProps) {
  const dialogOpen = useDialogOpen();
  const stageRef = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);
  const pendingProxy = useRef<string | null>(null);
  const wantPlay = useRef(false);
  const autoplayRef = useRef(autoplay);
  autoplayRef.current = autoplay;
  const timeRef = useRef(0);
  const [speed, setSpeed] = useState(1);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const blocked = covered || dialogOpen;
  const proxyPlayback = useProxyPlayback();
  const [, setPosterTick] = useState(0);
  const poster = clip ? cachedThumbnail(clip.path) : undefined;
  const rewinding = speed < 0;
  const canPlay = frameReady && !loadError;
  timeRef.current = time;

  useEffect(() => {
    if (!clip || cachedThumbnail(clip.path) !== undefined) return;
    let cancelled = false;
    void requestThumbnail(clip.path).then(() => {
      if (!cancelled) setPosterTick((tick) => tick + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [clip?.path]);

  useEffect(() => {
    if (!isTauri()) return;
    const node = stageRef.current;
    if (!node) return;
    const visible = Boolean(clip) && !blocked && !loadError;
    const cover = () =>
      infoOpen ? (document.querySelector(".clip-info-popup")?.getBoundingClientRect() ?? null) : null;
    let raf = 0;
    let stopped = false;
    let followUntil = 0;
    let lastSent = "";

    const schedule = () => {
      if (stopped || raf) return;
      raf = requestAnimationFrame(flush);
    };

    const frameKey = (payload: ReturnType<typeof picturePayload>) =>
      [
        payload.x,
        payload.y,
        payload.width,
        payload.height,
        payload.visible,
        payload.clipX,
        payload.clipY,
        payload.clipWidth,
        payload.clipHeight,
      ].join(",");

    const send = (payload: ReturnType<typeof picturePayload>) => {
      lastSent = frameKey(payload);
      // Do not wait for the previous frame. A drag moves faster than one
      // round trip, and the native side drops any frame that arrives late.
      void invoke("player_frame", payload);
    };

    const flush = () => {
      raf = 0;
      if (stopped) return;
      const payload = picturePayload(node, visible, cover());
      if (frameKey(payload) !== lastSent) send(payload);
      if (performance.now() < followUntil) schedule();
    };

    const follow = () => {
      followUntil = performance.now() + 220;
      flush();
    };

    const observer = new ResizeObserver(follow);
    observer.observe(node);
    window.addEventListener("resize", follow);
    window.addEventListener("pointerdown", follow);
    window.addEventListener("pointermove", follow);
    follow();
    return () => {
      stopped = true;
      observer.disconnect();
      window.removeEventListener("resize", follow);
      window.removeEventListener("pointerdown", follow);
      window.removeEventListener("pointermove", follow);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [clip, frameReady, blocked, loadError, infoOpen]);

  useEffect(() => {
    if (!isTauri()) return;
    if (!clip) {
      setFrameReady(false);
      setPlaying(false);
      setTime(0);
      setDuration(0);
      void invoke("player_rate", { rate: 0 });
      void invoke("player_frame", {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        visible: false,
        generation: FRAME_GENERATION,
        seq: nextFrameSeq(),
      });
      return;
    }
    let cancelled = false;
    wantPlay.current = autoplayRef.current;
    setFrameReady(false);
    setLoadError(false);
    setPlaying(false);
    setSpeed(1);
    setTime(0);
    setDuration(0);
    scrubbing.current = false;
    pendingProxy.current = null;
    void invoke("player_open", { path: clip.path }).catch(() => {
      if (!cancelled) setLoadError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [clip?.path, playToken]);

  useEffect(() => {
    if (!frameReady || !wantPlay.current) return;
    wantPlay.current = false;
    setPlaying(true);
    void invoke("player_rate", { rate: 1 });
  }, [frameReady, clip?.path, playToken]);

  useEffect(() => {
    if (!isTauri() || !nextClip) return;
    void invoke("player_preload", { path: nextClip.path });
  }, [nextClip?.path]);

  useEffect(() => {
    if (!isTauri() || !clip) return;
    let cancelled = false;
    const source = clip.path;
    const adopt = (playback: string) => {
      if (cancelled || !playback || playback === source) return;
      if (playback.endsWith(".part.mp4") || playback.endsWith(".fast.mp4")) return;
      if (scrubbing.current) {
        pendingProxy.current = playback;
        return;
      }
      void invoke("player_adopt", { source, proxy: playback });
    };
    const unlisten = listen<{ source: string; playback: string; mode?: string }>(
      "proxy-ready",
      (event) => {
        if (event.payload.source !== source) return;
        if (!proxyPlayback) return;
        if (event.payload.mode === "original" || event.payload.mode === "failed") return;
        adopt(event.payload.playback);
      },
    );
    return () => {
      cancelled = true;
      pendingProxy.current = null;
      void unlisten.then((stop) => stop());
    };
  }, [clip?.path, proxyPlayback]);

  useEffect(() => {
    if (!isTauri()) return;
    void invoke("player_muted", { muted });
  }, [muted, clip?.path]);

  useEffect(() => {
    if (!isTauri() || !clip) return;
    let stop = false;
    const pull = async () => {
      if (stop || scrubbing.current || rewinding) return;
      try {
        const state = await invoke<PlayerState>("player_state");
        if (stop || state.path !== clip.path) return;
        setDuration(state.duration);
        setFrameReady(state.ready);
        setLoadError(state.failed);
        if (!scrubbing.current && !rewinding) {
          setTime(state.time);
          if (speed === 1) setPlaying(state.playing);
        }
      } catch {
        // The next tick tries again.
      }
    };
    void pull();
    const timer = window.setInterval(() => void pull(), 100);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [clip?.path, rewinding, speed]);

  useEffect(() => {
    if (!rewinding || !canPlay) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = Math.max(0, timeRef.current + ((now - last) / 1000) * speed);
      last = now;
      timeRef.current = next;
      setTime(next);
      // Exact seek. A newer time waits until the one in flight finishes.
      void invoke("player_seek", { seconds: next, exact: false });
      if (next <= 0) {
        setSpeed(1);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [rewinding, speed, canPlay]);

  const togglePlay = () => {
    if (!canPlay) return;
    const atEnd = duration > 0 && timeRef.current >= duration - 0.08;
    if (atEnd) {
      timeRef.current = 0;
      setTime(0);
      setSpeed(1);
      setPlaying(true);
      void invoke("player_seek", { seconds: 0, exact: true });
      void invoke("player_rate", { rate: 1 });
      return;
    }
    if (speed !== 1) {
      setSpeed(1);
      void invoke("player_rate", { rate: 1 });
      setPlaying(true);
      return;
    }
    if (playing) {
      void invoke("player_rate", { rate: 0 });
      setPlaying(false);
    } else {
      void invoke("player_rate", { rate: 1 });
      setPlaying(true);
    }
  };

  const fastForward = () => {
    if (!canPlay) return;
    const next = speed > 1 ? nextShuttle(speed) : SHUTTLE_SPEEDS[0];
    setSpeed(next);
    setPlaying(true);
    void invoke("player_rate", { rate: next });
  };

  const rewind = () => {
    if (!canPlay) return;
    void invoke("player_rate", { rate: 0 });
    setPlaying(false);
    setSpeed(rewinding ? -nextShuttle(speed) : -SHUTTLE_SPEEDS[0]);
  };

  const seekWhileDragging = (seconds: number) => {
    timeRef.current = seconds;
    setTime(seconds);
    // Exact seek. A newer time waits until the one in flight finishes.
    void invoke("player_seek", { seconds, exact: false });
  };

  useEffect(() => {
    if (!playRef) return;
    playRef.current = canPlay ? togglePlay : null;
    return () => {
      playRef.current = null;
    };
  });

  const beginScrub = () => {
    scrubbing.current = true;
    void invoke("player_scrub_drag", { active: true });
    void invoke("player_rate", { rate: 0 });
    setPlaying(false);
    setSpeed(1);
  };

  const finishScrub = (seconds: number) => {
    scrubbing.current = false;
    setTime(seconds);
    void invoke("player_seek", { seconds, exact: true });
    void invoke("player_scrub_drag", { active: false, time: seconds });
    const pending = pendingProxy.current;
    pendingProxy.current = null;
    if (pending && clip) {
      void invoke("player_adopt", { source: clip.path, proxy: pending, time: seconds });
    }
  };

  const onScrubDown = () => {
    if (!canPlay || duration <= 0) return;
    beginScrub();
  };

  const onScrubUp = (event: ReactPointerEvent<HTMLInputElement>) => {
    finishScrub(Number(event.currentTarget.value));
  };

  return (
    <GlassPanel className="video-panel">
      <ClipInfoPopup clip={clip} open={infoOpen} onClose={() => setInfoOpen(false)} />
      <Flex direction="column" gap="3" height="100%">
        <div className="video-panel__title">
          <span className="section-label">Player</span>
          {clip && (
            <div className="video-panel__toggles">
              <button
                type="button"
                className={
                  muted
                    ? "video-panel__autoplay video-panel__autoplay--on"
                    : "video-panel__autoplay"
                }
                aria-pressed={muted}
                onClick={() => onMutedChange?.(!muted)}
              >
                <span className="video-panel__switch" aria-hidden>
                  <span />
                </span>
                Mute
                <span className="video-panel__autoplay-state">{muted ? "On" : "Off"}</span>
              </button>
              <button
                type="button"
                className={
                  autoplay
                    ? "video-panel__autoplay video-panel__autoplay--on"
                    : "video-panel__autoplay"
                }
                aria-pressed={autoplay}
                onClick={() => onAutoplayChange?.(!autoplay)}
              >
                <span className="video-panel__switch" aria-hidden>
                  <span />
                </span>
                Autoplay
                <span className="video-panel__autoplay-state">{autoplay ? "On" : "Off"}</span>
              </button>
            </div>
          )}
        </div>
        <Box
          flexGrow="1"
          className={clip ? "video-panel__stage video-panel__stage--video" : "video-panel__stage"}
          style={{ "--video-aspect": "16 / 9" } as CSSProperties}
        >
          <div ref={stageRef} className="video-panel__picture" />
          {clip && (
            <>
              <div className="video-panel__caption video-panel__caption--top">
                <span className="video-panel__caption-inner" title={clip.name}>
                  {clip.name}
                </span>
              </div>
              <div className="video-panel__caption video-panel__caption--bottom">
                <span className="video-panel__caption-inner">
                  {applied.length === 0 || !setup ? (
                    <span className="video-panel__caption-empty">No tags on this clip yet</span>
                  ) : (
                    orderedTags(setup, applied).map((tag) => (
                      <span
                        key={`${tag.category}-${tag.value}-${tag.index}`}
                        className="video-panel__caption-tag"
                        style={
                          {
                            "--tag-color": findCategory(setup, tag.category)?.color ?? "var(--mist)",
                          } as CSSProperties
                        }
                      >
                        {tag.value}
                      </span>
                    ))
                  )}
                </span>
              </div>
            </>
          )}
          {!clip ? (
            <p className="video-panel__idle">Select a clip from the bin.</p>
          ) : !isTauri() ? (
            <Text color="gray" size="2">
              Preview plays in the desktop app ({clip.name}).
            </Text>
          ) : (
            <div className="video-panel__video video-panel__native">
              {loadError ? (
                <Text color="red" size="2">
                  This clip couldn’t be loaded in the preview.
                </Text>
              ) : (
                !frameReady && (
                  <>
                    {poster && <img className="video-panel__poster" src={poster} alt="" />}
                    <div className="video-panel__preparing">
                      <div className="video-panel__preparing-card">
                        <Text size="2">Loading clip…</Text>
                      </div>
                    </div>
                  </>
                )
              )}
            </div>
          )}
          {speed !== 1 && (
            <span className="video-panel__speed">
              {rewinding ? "◀◀" : "▶▶"} {Math.abs(speed)}×
            </span>
          )}
        </Box>
        {clip && (
          <>
            <div className="video-panel__scrub">
              <span className="video-panel__time">{formatTime(time)}</span>
              <input
                type="range"
                className="video-panel__range"
                min={0}
                max={duration || 0}
                step="any"
                value={Math.min(time, duration || 0)}
                disabled={!canPlay || !duration}
                aria-label="Scrub"
                onPointerDown={onScrubDown}
                onChange={(event) => seekWhileDragging(Number(event.target.value))}
                onPointerUp={onScrubUp}
              />
              <span className="video-panel__time">{formatTime(duration)}</span>
            </div>
            <div className="video-panel__controls">
              <span />
              <div className="transport" role="group" aria-label="Playback">
                <button
                  type="button"
                  className="transport__button"
                  aria-label="Previous clip"
                  title="Previous clip"
                  disabled={!onPreviousClip}
                  onClick={onPreviousClip}
                >
                  <PreviousIcon />
                </button>
                <button
                  type="button"
                  className={
                    rewinding ? "transport__button transport__button--on" : "transport__button"
                  }
                  aria-label="Rewind"
                  title="Rewind (click again for faster)"
                  disabled={!canPlay}
                  onClick={rewind}
                >
                  <RewindIcon />
                </button>
                <button
                  type="button"
                  className="transport__button transport__button--play"
                  aria-label={playing && speed === 1 ? "Pause" : "Play"}
                  disabled={!canPlay}
                  onClick={togglePlay}
                >
                  {playing && speed === 1 ? <PauseIcon /> : <PlayIcon />}
                </button>
                <button
                  type="button"
                  className={
                    speed > 1 ? "transport__button transport__button--on" : "transport__button"
                  }
                  aria-label="Fast forward"
                  title="Fast forward (click again for faster)"
                  disabled={!canPlay}
                  onClick={fastForward}
                >
                  <FastForwardIcon />
                </button>
                <button
                  type="button"
                  className="transport__button"
                  aria-label="Next clip"
                  title="Next clip"
                  disabled={!onNextClip}
                  onClick={onNextClip}
                >
                  <NextIcon />
                </button>
              </div>
              <div className="video-panel__side">
                <button
                  type="button"
                  className={infoOpen ? "video-panel__info video-panel__info--on" : "video-panel__info"}
                  aria-label="Clip info"
                  aria-expanded={infoOpen}
                  title="Clip info"
                  onClick={() => setInfoOpen((value) => !value)}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 11v6" />
                    <path d="M12 8h.01" />
                  </svg>
                </button>
              </div>
            </div>
            {footer}
          </>
        )}
      </Flex>
    </GlassPanel>
  );
}
