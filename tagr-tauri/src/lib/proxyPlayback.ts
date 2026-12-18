import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { isTauri } from "./tauriEnv";

export const PROXY_PLAYBACK_KEY = "tagr.proxyPlayback";

const listeners = new Set<() => void>();

/** Proxy playback stays off until it is turned on. The choice is kept after that. */
export function proxyPlaybackEnabled(): boolean {
  try {
    return localStorage.getItem(PROXY_PLAYBACK_KEY) === "1";
  } catch {
    return false;
  }
}

/** Tell the player whether a finished proxy should replace the camera file. */
export async function syncProxyPlayback(): Promise<void> {
  if (!isTauri()) return;
  await invoke("set_proxy_playback", { enabled: proxyPlaybackEnabled() });
}

/** Saves the choice, updates the player, and switches the open clip if it needs to. */
export async function storeProxyPlayback(enabled: boolean): Promise<void> {
  localStorage.setItem(PROXY_PLAYBACK_KEY, enabled ? "1" : "0");
  listeners.forEach((listener) => listener());
  await syncProxyPlayback();
  if (isTauri()) {
    await invoke("player_sync_proxy");
  }
}

export function useProxyPlayback(): boolean {
  const [enabled, setEnabled] = useState(proxyPlaybackEnabled);

  useEffect(() => {
    const sync = () => setEnabled(proxyPlaybackEnabled());
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  return enabled;
}
