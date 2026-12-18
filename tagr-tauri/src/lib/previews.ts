import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import { isTauri } from "./tauriEnv";

type PreviewSource = { path: string; isProxy: boolean };
type OpenClip = { playback: string; pending: boolean };
type ProxyReady = { batch: number; source: string; playback: string; mode?: string };

type Entry = {
  /** Webview URL. Absent while a proxy is still being built, or when the encode failed. */
  playbackUrl?: string;
  pending: boolean;
  failed: boolean;
};

const cache = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();

/** What the bin can say about a clip's proxy, separate from the file the player has open. */
export type ProxyMark = "building" | "ready" | "original" | "failed";

const marks = new Map<string, ProxyMark>();
const markListeners = new Set<() => void>();

function setMark(path: string, mark: ProxyMark) {
  if (marks.get(path) === mark) return;
  marks.set(path, mark);
  markListeners.forEach((listener) => listener());
}

export function watchProxyMarks(listener: () => void) {
  markListeners.add(listener);
  return () => {
    markListeners.delete(listener);
  };
}

/** Per-clip proxy state. Clips still waiting show as building while a batch is running. */
export function useProxyMarks(paths: string[], building: boolean): Map<string, ProxyMark> {
  const [revision, setRevision] = useState(0);
  const key = paths.join("\0");
  useEffect(() => watchProxyMarks(() => setRevision((current) => current + 1)), []);
  useEffect(() => {
    ensureListener();
  }, []);
  return useMemo(() => {
    const map = new Map<string, ProxyMark>();
    if (!key) return map;
    for (const path of key.split("\0")) {
      const known = marks.get(path);
      if (known) map.set(path, known);
      else if (building) map.set(path, "building");
    }
    return map;
  }, [key, building, revision]);
}
let listening: Promise<void> | null = null;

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

/** Drop remembered playback URLs when the open folder changes. */
export function clearPreviewCache() {
  cache.clear();
  requests.clear();
  marks.clear();
  markListeners.forEach((listener) => listener());
}

const epochListeners = new Set<() => void>();

/** Forget every playback URL and tell open players to load the next proxy from disk. */
export function invalidatePlaybackCache() {
  cache.clear();
  requests.clear();
  marks.clear();
  markListeners.forEach((listener) => listener());
  epochListeners.forEach((listener) => listener());
}

export function watchPlaybackEpoch(listener: () => void) {
  epochListeners.add(listener);
  return () => {
    epochListeners.delete(listener);
  };
}

/** Fill the playback cache for clips whose proxy is already on disk, before any click. */
export async function warmClips(paths: string[]) {
  if (!isTauri() || paths.length === 0) return;
  ensureListener();
  try {
    const ready = await invoke<Array<{ path: string; playback: string }>>("plan_ready_clips", {
      paths,
    });
    for (const item of ready) {
      setMark(item.path, "ready");
      const existing = cache.get(item.path);
      if (existing?.playbackUrl && !existing.pending && !existing.failed) continue;
      storeOpen(item.path, { playback: item.playback, pending: false });
    }
  } catch {
    // A click still plans the clip on demand.
  }
}

function notify(path: string) {
  listeners.get(path)?.forEach((listener) => listener());
}

function subscribe(path: string, listener: () => void) {
  let set = listeners.get(path);
  if (!set) {
    set = new Set();
    listeners.set(path, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

function ensureListener() {
  if (!isTauri() || listening) return;
  listening = listen<ProxyReady>("proxy-ready", (event) => {
    storeReady(event.payload.source, event.payload.playback, event.payload.mode);
  })
    .then(() => undefined)
    .catch(() => {
      listening = null;
    });
}

/** A finished plan: the camera file when it can play as-is, or a proxy file. */
function storeReady(source: string, playback: string, mode?: string) {
  const original = convertFileSrc(source);
  const url = playback ? convertFileSrc(playback) : "";
  if (mode === "original") {
    cache.set(source, { playbackUrl: original, pending: false, failed: false });
    setMark(source, "original");
  } else if (mode === "failed" || !url || url === original) {
    cache.set(source, { pending: false, failed: true });
    setMark(source, "failed");
  } else {
    cache.set(source, { playbackUrl: url, pending: false, failed: false });
    setMark(source, "ready");
  }
  notify(source);
}

function storeOpen(path: string, hint: OpenClip) {
  const url = hint.playback ? convertFileSrc(hint.playback) : "";
  const existing = cache.get(path);
  // A proxy-ready event can land while a plan is still in flight. Keep the finished URL.
  if (hint.pending && existing?.playbackUrl && !existing.pending && !existing.failed) {
    return;
  }
  if (hint.pending || !url) {
    cache.set(path, { pending: true, failed: false });
  } else {
    // The camera file itself is only playable when the planner says it isn't waiting on a proxy.
    cache.set(path, { playbackUrl: url, pending: false, failed: false });
  }
  notify(path);
}

/** Playback URL for a clip we already know can be shown. Pending and failed clips return nothing. */
function playable(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const entry = cache.get(path);
  if (!entry || entry.pending || entry.failed) return undefined;
  return entry.playbackUrl;
}

export type PreviewState = {
  src: string | undefined;
  /** Resolved playback URL for the following clip, when that file is already safe to buffer. */
  nextSrc: string | undefined;
  /** Resolved playback URL for the previous clip, when that file is already safe to buffer. */
  previousSrc: string | undefined;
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
  previousPath?: string,
): PreviewState {
  const [src, setSrc] = useState<string | undefined>(() => playable(path));
  const [nextSrc, setNextSrc] = useState<string | undefined>(() => playable(nextPath));
  const [previousSrc, setPreviousSrc] = useState<string | undefined>(() => playable(previousPath));
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [shownPath, setShownPath] = useState(path);
  const [shownNext, setShownNext] = useState(nextPath);
  const [shownPrevious, setShownPrevious] = useState(previousPath);
  const [epoch, setEpoch] = useState(0);

  useEffect(() => watchPlaybackEpoch(() => setEpoch((current) => current + 1)), []);

  if (path !== shownPath) {
    const entry = path ? cache.get(path) : undefined;
    const url = playable(path);
    setShownPath(path);
    setSrc(url);
    setWaiting(Boolean(entry?.pending) && !url);
    setFailed(Boolean(entry?.failed));
  }

  if (nextPath !== shownNext) {
    setShownNext(nextPath);
    setNextSrc(playable(nextPath));
  }

  if (previousPath !== shownPrevious) {
    setShownPrevious(previousPath);
    setPreviousSrc(playable(previousPath));
  }

  useEffect(() => {
    if (!path || !isTauri()) return;
    let cancelled = false;
    const cachedUrl = playable(path);

    const pull = () => {
      if (cancelled) return;
      const entry = cache.get(path);
      if (!entry) return;
      if (entry.failed) {
        setFailed(true);
        setWaiting(false);
        setSrc(undefined);
        return;
      }
      if (entry.playbackUrl && !entry.pending) {
        setSrc((current) => {
          if (current && current !== entry.playbackUrl) captureRef?.current?.();
          return entry.playbackUrl;
        });
        setWaiting(false);
        setFailed(false);
        return;
      }
      if (entry.pending) {
        setWaiting(true);
        setFailed(false);
      }
    };

    if (!cachedUrl) {
      const entry = cache.get(path);
      setSrc(undefined);
      setFailed(entry?.failed ?? false);
      setWaiting(entry?.pending ?? false);
    }

    const unsubscribe = subscribe(path, pull);
    ensureListener();
    if (cachedUrl) {
      return () => {
        cancelled = true;
        unsubscribe();
      };
    }

    void invoke<OpenClip>("open_clip", { path, prioritize: true })
      .then((hint) => {
        if (cancelled) return;
        storeOpen(path, hint);
      })
      .catch(() => {
        if (!cancelled) setWaiting(true);
      });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [path, captureRef, epoch]);

  useEffect(() => {
    if (!nextPath || !isTauri()) {
      setNextSrc(undefined);
      return;
    }
    let cancelled = false;
    const pull = () => {
      if (!cancelled) setNextSrc(playable(nextPath));
    };
    const unsubscribe = subscribe(nextPath, pull);
    ensureListener();
    const known = playable(nextPath);
    if (known) {
      setNextSrc(known);
      return () => {
        cancelled = true;
        unsubscribe();
      };
    }
    // While the active clip is still waiting on its own proxy, don't let the next one jump the queue.
    const prioritize = Boolean(src);
    void invoke<OpenClip>("open_clip", { path: nextPath, prioritize })
      .then((hint) => {
        if (cancelled) return;
        storeOpen(nextPath, hint);
        setNextSrc(playable(nextPath));
      })
      .catch(() => {
        if (!cancelled) setNextSrc(undefined);
      });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [nextPath, src, epoch]);

  useEffect(() => {
    if (!previousPath || !isTauri()) {
      setPreviousSrc(undefined);
      return;
    }
    let cancelled = false;
    const pull = () => {
      if (!cancelled) setPreviousSrc(playable(previousPath));
    };
    const unsubscribe = subscribe(previousPath, pull);
    ensureListener();
    const known = playable(previousPath);
    if (known) {
      setPreviousSrc(known);
      return () => {
        cancelled = true;
        unsubscribe();
      };
    }
    void invoke<OpenClip>("open_clip", { path: previousPath, prioritize: false })
      .then((hint) => {
        if (cancelled) return;
        storeOpen(previousPath, hint);
        setPreviousSrc(playable(previousPath));
      })
      .catch(() => {
        if (!cancelled) setPreviousSrc(undefined);
      });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [previousPath, src, epoch]);

  return { src, nextSrc, previousSrc, waiting: waiting && !failed, failed };
}

function asBytes(value: ArrayBuffer | Uint8Array | number[]): Uint8Array {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return new Uint8Array(value);
}

function codecFromInit(bytes: Uint8Array): string | null {
  let avc: string | null = null;
  let audio = false;
  for (let i = 0; i + 8 < bytes.length; i += 1) {
    if (bytes[i] === 0x61 && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x63 && bytes[i + 3] === 0x43) {
      const hex = (n: number) => n.toString(16).padStart(2, "0");
      avc = `avc1.${hex(bytes[i + 5])}${hex(bytes[i + 6])}${hex(bytes[i + 7])}`;
    }
    if (bytes[i] === 0x6d && bytes[i + 1] === 0x70 && bytes[i + 2] === 0x34 && bytes[i + 3] === 0x61) {
      audio = true;
    }
  }
  if (!avc) return null;
  return audio ? `${avc}, mp4a.40.2` : avc;
}

/** Byte length of the complete top-level MP4 boxes at the start of `bytes`. */
function completeLength(bytes: Uint8Array): number {
  let offset = 0;
  while (offset + 8 <= bytes.length) {
    const size =
      ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>>
      0;
    if (size < 8 || offset + size > bytes.length) break;
    offset += size;
  }
  return offset;
}

/**
 * Plays a proxy while it is still being written. The camera file itself is never attached.
 * Returns a blob URL once the media element can attach the stream.
 */
export function useProxyStream(path: string | undefined, active: boolean): string | undefined {
  const [url, setUrl] = useState<string | undefined>();

  useEffect(() => {
    setUrl(undefined);
    if (!path || !active || !isTauri() || typeof MediaSource === "undefined") return;
    let cancelled = false;
    let timer = 0;
    const media = new MediaSource();
    const objectUrl = URL.createObjectURL(media);
    let source: SourceBuffer | null = null;
    let offset = 0;
    let pending = new Uint8Array();
    let held = new Uint8Array();
    const queue: Uint8Array[] = [];
    let appending = false;
    let seen = -1;
    let live = false;
    let abandoned = false;

    const flush = () => {
      if (!source || appending || queue.length === 0 || source.updating) return;
      const next = queue.shift();
      if (!next) return;
      appending = true;
      try {
        const copy = new Uint8Array(next.byteLength);
        copy.set(next);
        source.appendBuffer(copy);
      } catch {
        appending = false;
      }
    };

    const attach = () => {
      if (cancelled || source || media.readyState !== "open") return;
      const codec = codecFromInit(held);
      if (!codec) return;
      const mime = `video/mp4; codecs="${codec}"`;
      if (!MediaSource.isTypeSupported(mime)) return;
      try {
        source = media.addSourceBuffer(mime);
      } catch {
        return;
      }
      source.addEventListener("updateend", () => {
        appending = false;
        flush();
      });
      if (held.length > 0) queue.push(held);
      held = new Uint8Array();
      flush();
    };

    const take = (ready: Uint8Array) => {
      if (source) {
        queue.push(ready);
        flush();
        return;
      }
      const merged = new Uint8Array(held.length + ready.length);
      merged.set(held);
      merged.set(ready, held.length);
      held = merged;
      attach();
    };

    const pump = async () => {
      if (cancelled) return;
      try {
        const size = await invoke<number>("proxy_partial_size", { path });
        if (cancelled || abandoned) return;
        if (!live) {
          // A leftover partial from an earlier run stays the same size. A live encode grows.
          if (seen >= 0 && size !== seen && size > 0) {
            live = true;
            offset = 0;
            pending = new Uint8Array();
          } else {
            seen = size;
            if (!cancelled) timer = window.setTimeout(() => void pump(), 80);
            return;
          }
        } else if (size < offset) {
          // The encode was interrupted and the partial was removed or restarted.
          abandoned = true;
          return;
        }
        seen = size;
        const chunk = await invoke<ArrayBuffer | number[]>("read_proxy_chunk", { path, offset });
        if (cancelled) return;
        const bytes = asBytes(chunk);
        if (bytes.length > 0) {
          offset += bytes.length;
          const merged = new Uint8Array(pending.length + bytes.length);
          merged.set(pending);
          merged.set(bytes, pending.length);
          const complete = completeLength(merged);
          if (complete > 0) {
            take(merged.slice(0, complete));
            pending = merged.slice(complete);
          } else {
            pending = merged;
          }
        }
      } catch {
        // The finished proxy still arrives through proxy-ready.
      }
      if (!cancelled) timer = window.setTimeout(() => void pump(), 80);
    };

    media.addEventListener("sourceopen", () => {
      attach();
    });
    // sourceopen fires only after a video element attaches this URL.
    setUrl(objectUrl);
    void pump();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
    };
  }, [path, active]);

  return url;
}
