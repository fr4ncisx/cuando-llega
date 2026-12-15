import type { ServiceModeFilter, TerminalId } from "./arrivals";

export type ConsentStatus = "undecided" | "accepted" | "rejected";
export type UsageEventType = "app_open" | "filter_change" | "arrival_refresh" | "theme_toggle";

const CONSENT_KEY = "cuandollega:telemetry-consent:v1";
const DEVICE_TELEMETRY_KEY = "cuandollega:telemetry-device:v1";

export function readDeviceTelemetryEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(DEVICE_TELEMETRY_KEY) !== "disabled";
  } catch {
    return true;
  }
}

export function writeDeviceTelemetryEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DEVICE_TELEMETRY_KEY, enabled ? "enabled" : "disabled");
  } catch {
  }
}

export function readConsentStatus(): ConsentStatus {
  if (typeof window === "undefined") return "undecided";
  try {
    const val = window.localStorage.getItem(CONSENT_KEY);
    if (val === "accepted" || val === "rejected") return val;
    return "undecided";
  } catch {
    return "undecided";
  }
}

export function writeConsentStatus(status: Exclude<ConsentStatus, "undecided">): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CONSENT_KEY, status);
  } catch {
  }
}

export function detectBrowserFamily(ua: string): "chrome" | "safari" | "firefox" | "edge" | "other" {
  const lower = ua.toLowerCase();
  if (lower.includes("edg/")) return "edge";
  if (lower.includes("firefox/")) return "firefox";
  if (lower.includes("chrome/") || lower.includes("crios/")) return "chrome";
  if (lower.includes("safari/")) return "safari";
  return "other";
}

export function detectOsFamily(ua: string): "android" | "ios" | "windows" | "macos" | "linux" | "other" {
  const lower = ua.toLowerCase();
  if (lower.includes("android")) return "android";
  if (lower.includes("iphone") || lower.includes("ipad") || lower.includes("ipod")) return "ios";
  if (lower.includes("windows")) return "windows";
  if (lower.includes("mac os") || lower.includes("macintosh")) return "macos";
  if (lower.includes("linux")) return "linux";
  return "other";
}

export function detectDeviceFormFactor(width: number, ua: string): "mobile" | "tablet" | "desktop" {
  const lower = ua.toLowerCase();
  if (lower.includes("ipad") || (width >= 600 && width <= 1024 && lower.includes("android"))) {
    return "tablet";
  }
  if (width <= 767 || lower.includes("mobi")) return "mobile";
  return "desktop";
}

export function detectViewportBucket(width: number): "xs_lt_375" | "sm_375_430" | "md_431_768" | "lg_gt_768" {
  if (width < 375) return "xs_lt_375";
  if (width <= 430) return "sm_375_430";
  if (width <= 768) return "md_431_768";
  return "lg_gt_768";
}

export async function dispatchTelemetryIfConsented(params: {
  eventType: UsageEventType;
  origin: TerminalId;
  carrierFilter: string;
  modeFilter: ServiceModeFilter;
  theme: "dark" | "light";
  consentOverride?: ConsentStatus;
}): Promise<boolean> {
  const status = params.consentOverride ?? readConsentStatus();
  if (status !== "accepted") {
    return false;
  }
  const includeDeviceMeta = readDeviceTelemetryEnabled();
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const width = typeof window !== "undefined" ? window.innerWidth : 390;

  try {
    await fetch("/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        eventType: params.eventType,
        origin: params.origin,
        carrierFilter: params.carrierFilter,
        modeFilter: params.modeFilter,
        theme: params.theme,
        browserFamily: includeDeviceMeta ? detectBrowserFamily(ua) : "omitted",
        osFamily: includeDeviceMeta ? detectOsFamily(ua) : "omitted",
        deviceFormFactor: includeDeviceMeta ? detectDeviceFormFactor(width, ua) : "omitted",
        viewportBucket: includeDeviceMeta ? detectViewportBucket(width) : "omitted",
        occurredAt: new Date().toISOString(),
      }),
    });
    return true;
  } catch {
    return false;
  }
}
