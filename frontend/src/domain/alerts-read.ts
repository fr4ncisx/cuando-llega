import type { CorridorAlert } from "./arrivals";

const READ_ALERTS_KEY = "cuandollega:read-alerts:v1";
const REMEMBER_ALERTS_KEY = "cuandollega:remember-alerts-enabled:v1";
const MAX_STORED_IDS = 50;

export function readRememberAlertsEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(REMEMBER_ALERTS_KEY) !== "disabled";
  } catch {
    return true;
  }
}

export function clearReadAlertIds(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(READ_ALERTS_KEY);
  } catch {
  }
}

export function writeRememberAlertsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(REMEMBER_ALERTS_KEY, enabled ? "enabled" : "disabled");
    if (!enabled) {
      clearReadAlertIds();
    }
  } catch {
  }
}

export function readReadAlertIds(): string[] {
  if (typeof window === "undefined" || !readRememberAlertsEnabled()) return [];
  try {
    const raw = window.localStorage.getItem(READ_ALERTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

export function writeReadAlertIds(ids: readonly string[]): string[] {
  if (!readRememberAlertsEnabled()) {
    clearReadAlertIds();
    return [];
  }
  const unique = Array.from(new Set(ids.filter((id) => typeof id === "string" && id.length > 0))).slice(
    -MAX_STORED_IDS,
  );
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(READ_ALERTS_KEY, JSON.stringify(unique));
    } catch {
    }
  }
  return unique;
}

export function markAlertsAsRead(
  existingIds: readonly string[],
  alertIdsToMark: readonly string[],
): string[] {
  return writeReadAlertIds([...existingIds, ...alertIdsToMark]);
}

export function countUnreadAlerts(
  alerts: readonly CorridorAlert[],
  readIds: readonly string[],
): number {
  const readSet = new Set(readIds);
  let count = 0;
  for (const alert of alerts) {
    if (!readSet.has(alert.id)) {
      count++;
    }
  }
  return count;
}
