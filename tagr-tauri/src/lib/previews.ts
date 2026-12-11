import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState, type MutableRefObject } from "react";
import { isTauri } from "./tauriEnv";

type PreviewSource = { path: string; isProxy: boolean };
type OpenClip = { playback: string; pending: boolean };
type ProxyReady = { batch: number; source: string; playback: string };

const requests = new Map<string, Promise<string>>();

export function requestPreview(path: string): Promise<string> {
  let request = requests.get(path);
  if (!request) {
    request = invoke<PreviewSource>("clip_preview", { path })
      .then((source) => convertFileSrc(source.path))
      .catch(() => {
        requests.delete(path);
        return convertFileSrc(path);
      });
    requests.set(path, request);
  }
  return request;
}

export type PreviewState = {
  src: string | undefined;
  /** The camera file would decode as a broken green frame, so the player waits for a proxy. */
  waiting: boolean;
  failed: boolean;
};

/**
 * Plays a file the webview can decode. Footage that needs a proxy stays on its poster until that
 * proxy exists, because the raw 10-bit 4:2:2 frame paints as a green half-picture.
 */
export function useClipPreview(
  path: string | undefined,
  nextPath: string | undefined,
  captureRef?: MutableRefObject<(() => void) | null>,
): PreviewState {
  const [src, setSrc] = useState<string | undefined>();
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [shownPath, setShownPath] = useState(path);
  if (path !== shownPath) {
    setShownPath(path);
    setSrc(undefined);
    setWaiting(false);
    setFailed(false);
  }

  useEffect(() => {
    setSrc(undefined);
    setWaiting(false);
    setFailed(false);
    if (!path || !isTauri()) return;

    let cancelled = false;
    const original = convertFileSrc(path);
    let shown = "";

    const usePlayback = (playback: string) => {
      if (cancelled || !playback) return;
      const next = convertFileSrc(playback);
      // A still-raw camera file is what paints the green half-frame. Never hand it to the player.
      if (next === original) {
        setWaiting(false);
        setFailed(true);
        return;
      }
      if (next === shown) return;
      if (shown) captureRef?.current?.();
      shown = next;
      setWaiting(false);
      setSrc(next);
      if (nextPath) void invoke("open_clip", { path: nextPath });
    };

    const watch = async () => {
      const stop = await listen<ProxyReady>("proxy-ready", (event) => {
        if (event.payload.source === path) usePlayback(event.payload.playback);
      });
      if (cancelled) {
        stop();
        return;
      }
      try {
        const hint = await invoke<OpenClip>("open_clip", { path });
        if (cancelled) return stop;
        if (hint.pending) {
          setWaiting(true);
        } else if (convertFileSrc(hint.playback) === original) {
          shown = original;
          setWaiting(false);
          setSrc(original);
          if (nextPath) void invoke("open_clip", { path: nextPath });
        } else {
          usePlayback(hint.playback);
        }
      } catch {
        setWaiting(true);
      }
      return stop;
    };

    const ready = watch();
    return () => {
      cancelled = true;
      void ready.then((stop) => stop?.());
    };
  }, [path, nextPath, captureRef]);

  return { src, waiting: waiting && !failed, failed };
}
