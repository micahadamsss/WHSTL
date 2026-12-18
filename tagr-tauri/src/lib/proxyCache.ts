import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./tauriEnv";

export const PROXY_CACHE_KEY = "tagr.proxyCacheGb";

/** Proxy cache cap in gigabytes. Missing or invalid values use 30. */
export function proxyCacheGb(): number {
  const saved = Number(localStorage.getItem(PROXY_CACHE_KEY));
  if (!Number.isFinite(saved) || saved < 1) return 30;
  return Math.min(500, Math.round(saved));
}

/** Saves the cap and asks the app to drop the least recently used proxies past it. */
export function storeProxyCacheGb(gigabytes: number): number {
  const value = Math.min(500, Math.max(1, Math.round(gigabytes) || 30));
  localStorage.setItem(PROXY_CACHE_KEY, String(value));
  if (isTauri()) {
    void invoke("set_proxy_cache_limit", { gigabytes: value });
  }
  return value;
}
