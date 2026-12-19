import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { isTauri } from "./tauriEnv";

export const PROXY_PLAYBACK_KEY = "tagr.proxyPlayback";

const listeners = new Set<() => void>();

/** Proxy playback is paused. Clips stay on the camera file. */
export function proxyPlaybackEnabled(): boolean {
  return false;
}

/** Keep the player on the camera file, including a clip that was already on a proxy. */
export async function syncProxyPlayback(): Promise<void> {
  if (!isTauri()) return;
  try {
    localStorage.setItem(PROXY_PLAYBACK_KEY, "0");
  } catch {
    // The player still stays on the camera file.
  }
  await invoke("set_proxy_playback", { enabled: false });
  await invoke("player_sync_proxy");
}

/** Proxy playback stays paused. A saved choice cannot turn it back on. */
export async function storeProxyPlayback(_enabled: boolean): Promise<void> {
  listeners.forEach((listener) => listener());
  await syncProxyPlayback();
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
