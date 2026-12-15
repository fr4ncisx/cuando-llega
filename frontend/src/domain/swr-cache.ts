import type { ArrivalsResponse, TerminalId } from "./arrivals";

interface CachedEnvelope {
  cachedAtMs: number;
  payload: ArrivalsResponse;
}

const KEY_PREFIX = "cuandollega:arrivals:v1:";
const OFFLINE_CACHE_ENABLED_KEY = "cuandollega:offline-cache-enabled:v1";

export function cacheKeyForOrigin(origin: TerminalId): string {
  return `${KEY_PREFIX}${origin}`;
}

export function readOfflineCacheEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(OFFLINE_CACHE_ENABLED_KEY) !== "disabled";
  } catch {
    return true;
  }
}

export function clearCachedArrivals(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(cacheKeyForOrigin("santa_fe"));
    window.localStorage.removeItem(cacheKeyForOrigin("parana"));
  } catch {
  }
}

export function writeOfflineCacheEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OFFLINE_CACHE_ENABLED_KEY, enabled ? "enabled" : "disabled");
    if (!enabled) {
      clearCachedArrivals();
    }
  } catch {
  }
}

export function readCachedArrivals(
  origin: TerminalId,
  nowMs: number,
  maxAgeMs: number,
): ArrivalsResponse | null {
  if (typeof window === "undefined" || !readOfflineCacheEnabled()) return null;
  try {
    const raw = window.localStorage.getItem(cacheKeyForOrigin(origin));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedEnvelope>;
    if (
      typeof parsed.cachedAtMs !== "number" ||
      !parsed.payload ||
      parsed.payload.origin !== origin
    ) {
      return null;
    }
    if (nowMs - parsed.cachedAtMs > maxAgeMs) {
      window.localStorage.removeItem(cacheKeyForOrigin(origin));
      return null;
    }
    return parsed.payload;
  } catch {
    return null;
  }
}

export function writeCachedArrivals(
  origin: TerminalId,
  payload: ArrivalsResponse,
  nowMs: number,
): void {
  if (typeof window === "undefined" || !readOfflineCacheEnabled()) return;
  try {
    const envelope: CachedEnvelope = { cachedAtMs: nowMs, payload };
    window.localStorage.setItem(cacheKeyForOrigin(origin), JSON.stringify(envelope));
  } catch {
  }
}
