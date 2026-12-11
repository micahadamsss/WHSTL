import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { isTauri } from "./tauriEnv";

const MAX_CONCURRENT = 3;

const ready = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();
const waiting: Array<() => void> = [];
let running = 0;

function schedule<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      running += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          running -= 1;
          waiting.shift()?.();
        });
    };
    if (running < MAX_CONCURRENT) run();
    else waiting.push(run);
  });
}

/** `undefined` means not requested yet; `null` means no thumbnail could be made. */
export function cachedThumbnail(path: string): string | null | undefined {
  return ready.get(path);
}

export function requestThumbnail(path: string): Promise<string | null> {
  if (ready.has(path)) return Promise.resolve(ready.get(path) ?? null);
  if (!isTauri()) return Promise.resolve(null);
  let request = pending.get(path);
  if (!request) {
    request = schedule(() => invoke<string | null>("clip_thumbnail", { path }))
      .then((file) => (file ? convertFileSrc(file) : null))
      .catch(() => null)
      .then((url) => {
        ready.set(path, url);
        pending.delete(path);
        return url;
      });
    pending.set(path, request);
  }
  return request;
}
