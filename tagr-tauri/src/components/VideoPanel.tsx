import { Box, Button, Flex, Text } from "@radix-ui/themes";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { ClipFile } from "../types/clip";
import { GlassPanel } from "./GlassPanel";
import {
  FastForwardIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  RewindIcon,
} from "./TransportIcons";
import { isTauri } from "../lib/tauriEnv";
import { useClipPreview } from "../lib/previews";
import { cachedThumbnail } from "../lib/thumbnails";
import "./video-panel.css";

type VideoPanelProps = {
  clip: ClipFile | null;
  nextClip?: ClipFile | null;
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
};

const SHUTTLE_SPEEDS = [2, 4, 8];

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
}: VideoPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const wantPlay = useRef(false);
  const autoplayRef = useRef(autoplay);
  autoplayRef.current = autoplay;
  const scrub = useRef<{ x: number; dragged: boolean } | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const resumeRef = useRef<{ time: number; playing: boolean } | null>(null);
  const captureRef = useRef<(() => void) | null>(null);
  captureRef.current = () => {
    const el = videoRef.current;
    if (!el || el.currentTime < 0.25) {
      resumeRef.current = null;
      return;
    }
    resumeRef.current = { time: el.currentTime, playing: !el.paused };
  };
  const [playing, setPlaying] = useState(false);
  /** 1 is normal playback; above 1 fast-forwards; below 0 rewinds at that multiple. */
  const [speed, setSpeed] = useState(1);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [aspect, setAspect] = useState(16 / 9);
  const { src, waiting, failed } = useClipPreview(clip?.path, nextClip?.path, captureRef);
  const poster = clip ? cachedThumbnail(clip.path) : undefined;
  const rewinding = speed < 0;

  useEffect(() => {
    setPlaying(false);
    setSpeed(1);
    setTime(0);
    setDuration(0);
    setLoadError(false);
  }, [clip?.path]);

  useEffect(() => {
    setLoadError(false);
  }, [src]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const el = videoRef.current;
      if (el) setTime(el.currentTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  // WebKit can't play backwards, so rewind steps the playhead each frame while paused.
  useEffect(() => {
    if (!rewinding) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const el = videoRef.current;
      if (!el) return;
      const next = Math.max(0, el.currentTime + ((now - last) / 1000) * speed);
      last = now;
      el.currentTime = next;
      setTime(next);
      if (next <= 0) {
        setSpeed(1);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [rewinding, speed]);

  const applyRate = (rate: number) => {
    const el = videoRef.current;
    if (el) el.playbackRate = rate;
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (speed !== 1) {
      setSpeed(1);
      applyRate(1);
      if (el.paused) void el.play();
      return;
    }
    if (el.paused) void el.play();
    else el.pause();
  };

  const fastForward = () => {
    const el = videoRef.current;
    if (!el) return;
    const next = speed > 1 ? nextShuttle(speed) : SHUTTLE_SPEEDS[0];
    setSpeed(next);
    applyRate(next);
    if (el.paused) void el.play();
  };

  const rewind = () => {
    const el = videoRef.current;
    if (!el) return;
    el.pause();
    applyRate(1);
    setSpeed(rewinding ? -nextShuttle(speed) : -SHUTTLE_SPEEDS[0]);
  };

  const seek = (next: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = next;
    setTime(next);
  };

  const canPlay = Boolean(src && !loadError);
  const active = playing || rewinding;

  useEffect(() => {
    wantPlay.current = autoplayRef.current && Boolean(clip);
  }, [clip?.path, playToken]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !src || !wantPlay.current || loadError || failed) return;
    void el.play().then(
      () => {
        wantPlay.current = false;
      },
      () => {},
    );
  }, [src, clip?.path, playToken, loadError, failed]);

  const onScrubDown = (event: ReactPointerEvent<HTMLVideoElement>) => {
    if (!canPlay || !Number.isFinite(duration) || duration <= 0) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Capture is best-effort inside the webview.
    }
    scrub.current = { x: event.clientX, dragged: false };
  };

  const onScrubMove = (event: ReactPointerEvent<HTMLVideoElement>) => {
    const drag = scrub.current;
    const el = videoRef.current;
    if (!drag || !el || !Number.isFinite(duration) || duration <= 0) return;
    if (!drag.dragged && Math.abs(event.clientX - drag.x) < 4) return;
    if (!drag.dragged) {
      drag.dragged = true;
      setScrubbing(true);
      el.pause();
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
    seek(Math.min(duration, Math.max(0, ratio * duration)));
  };

  const onScrubUp = () => {
    const drag = scrub.current;
    scrub.current = null;
    setScrubbing(false);
    if (drag && !drag.dragged && canPlay) togglePlay();
  };

  useEffect(() => {
    if (!playRef) return;
    playRef.current = canPlay ? togglePlay : null;
    return () => {
      playRef.current = null;
    };
  });

  return (
    <GlassPanel className="video-panel">
      <Flex direction="column" gap="3" height="100%">
        <div className="video-panel__title">
          <span className="section-label">Player</span>
          {clip && (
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
          )}
        </div>
        <Box
          flexGrow="1"
          className={
            clip && canPlay ? "video-panel__stage video-panel__stage--video" : "video-panel__stage"
          }
          style={{ "--video-aspect": aspect } as CSSProperties}
        >
          {!clip ? (
            <p className="video-panel__idle">Select a clip from the bin.</p>
          ) : !isTauri() ? (
            <Text color="gray" size="2">
              Preview plays in the desktop app ({clip.name}).
            </Text>
          ) : loadError || failed ? (
            <Text color="red" size="2">
              This clip couldn’t be loaded in the preview.
            </Text>
          ) : !src ? (
            <div className="video-panel__preparing">
              {poster && <img className="video-panel__poster" src={poster} alt="" />}
              <div className="video-panel__preparing-card">
                <Text size="2">{waiting ? "Generating preview…" : "Loading clip…"}</Text>
              </div>
            </div>
          ) : (
            <video
              key={clip?.path}
              ref={videoRef}
              className={
                scrubbing ? "video-panel__video video-panel__video--scrubbing" : "video-panel__video"
              }
              src={src}
              preload="auto"
              playsInline
              onPointerDown={onScrubDown}
              onPointerMove={onScrubMove}
              onPointerUp={onScrubUp}
              onPointerCancel={onScrubUp}
              onLoadedMetadata={(event) => {
                const el = event.currentTarget;
                setDuration(el.duration || 0);
                if (el.videoWidth && el.videoHeight) setAspect(el.videoWidth / el.videoHeight);
                if (wantPlay.current) {
                  void el.play().then(
                    () => {
                      wantPlay.current = false;
                    },
                    () => {},
                  );
                }
                const resume = resumeRef.current;
                if (resume && resume.time > 0 && resume.time < (el.duration || Infinity)) {
                  el.currentTime = resume.time;
                  resumeRef.current = null;
                  if (resume.playing) void el.play();
                } else if (el.currentTime === 0 && !wantPlay.current) {
                  // Nudge off zero so WebKit paints the first frame without playing.
                  el.currentTime = 0.001;
                }
              }}
              onTimeUpdate={(event) => {
                if (!playing && !rewinding) setTime(event.currentTarget.currentTime);
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => {
                setPlaying(false);
                setSpeed((current) => (current > 1 ? 1 : current));
              }}
              onEnded={() => {
                setPlaying(false);
                setSpeed(1);
                applyRate(1);
              }}
              onError={() => setLoadError(true)}
            />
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
            onChange={(event) => seek(Number(event.target.value))}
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
              aria-label={active && speed === 1 ? "Pause" : "Play"}
              disabled={!canPlay}
              onClick={togglePlay}
            >
              {active && speed === 1 ? <PauseIcon /> : <PlayIcon />}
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
            <Button size="1" variant="soft" color="gray" disabled>
              Mark in / out
            </Button>
          </div>
        </div>
        {footer}
        </>
        )}
      </Flex>
    </GlassPanel>
  );
}
