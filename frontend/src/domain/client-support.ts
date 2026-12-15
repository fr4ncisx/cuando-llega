import pkg from "../../package.json";
import {
  detectBrowserFamily,
  detectDeviceFormFactor,
  detectOsFamily,
} from "./telemetry";

export const APP_VERSION = pkg.version;
export const CLIENT_HASH_STORAGE_KEY = "cuandollega:support-client-hash:v1";

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const ALLOWED_AUDIT_ROUTES = new Set([
  "/",
  "/schedules",
  "/map",
  "/alerts",
  "/info",
  "/privacy",
  "/developers",
  "/report",
]);

export type BugReportCategory = "schedules" | "map" | "alerts" | "ui" | "other";

export interface BugReportReceipt {
  reportCode: string;
  appVersion: string;
  createdAt: string;
}

function readClientEnvironmentMeta(rawPath: string | null | undefined) {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const width = typeof window !== "undefined" ? window.innerWidth : 390;
  return {
    route: normalizeAuditRoute(rawPath),
    browserFamily: detectBrowserFamily(ua),
    osFamily: detectOsFamily(ua),
    deviceFormFactor: detectDeviceFormFactor(width, ua),
  };
}

let cachedHash: string | null = null;
let inflightPromise: Promise<string | null> | null = null;

export function normalizeAuditRoute(rawPath: string | null | undefined): string {
  if (!rawPath) return "/";
  if (ALLOWED_AUDIT_ROUTES.has(rawPath)) return rawPath;
  if (rawPath.startsWith("/map/")) return "/map";
  if (rawPath.startsWith("/alerts/")) return "/alerts";
  if (rawPath.startsWith("/info/")) return "/info";
  if (rawPath.startsWith("/privacy/")) return "/privacy";
  if (rawPath.startsWith("/developers/")) return "/developers";
  if (rawPath.startsWith("/report/")) return "/report";
  if (rawPath.startsWith("/schedules/")) return "/schedules";
  return "/";
}

export function readStoredClientHash(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CLIENT_HASH_STORAGE_KEY)?.trim().toLowerCase() ?? "";
    return SHA256_HEX_RE.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function writeStoredClientHash(hash: string): void {
  if (typeof window === "undefined" || !SHA256_HEX_RE.test(hash)) return;
  try {
    window.localStorage.setItem(CLIENT_HASH_STORAGE_KEY, hash);
  } catch {
    return;
  }
}

export function resetClientSupportCacheForTest(): void {
  cachedHash = null;
  inflightPromise = null;
}

export async function ensureClientSupportHash(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const stored = readStoredClientHash();
  if (cachedHash && cachedHash === stored) {
    return cachedHash;
  }
  if (inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = (async () => {
    try {
      const res = await fetch("/api/client-id", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appVersion: APP_VERSION,
          existingClientHash: stored ?? "",
        }),
        cache: "no-store",
      });
      if (!res.ok) {
        return stored;
      }
      const data = (await res.json()) as { clientHash?: string };
      const returned = data.clientHash?.trim().toLowerCase() ?? "";
      if (SHA256_HEX_RE.test(returned)) {
        cachedHash = returned;
        writeStoredClientHash(returned);
        return returned;
      }
      return stored;
    } catch {
      return stored;
    } finally {
      inflightPromise = null;
    }
  })();

  return inflightPromise;
}

export async function submitBugReport(input: {
  clientHash: string;
  category: BugReportCategory;
  description: string;
  route: string;
  challengeToken: string;
  challengeNonce: string;
  website?: string;
}): Promise<{ ok: true; receipt: BugReportReceipt } | { ok: false; error: string }> {
  const envMeta = readClientEnvironmentMeta(input.route);
  const res = await fetch("/api/bug-reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientHash: input.clientHash,
      appVersion: APP_VERSION,
      category: input.category,
      description: input.description,
      ...envMeta,
      challengeToken: input.challengeToken,
      challengeNonce: input.challengeNonce,
      website: input.website ?? "",
    }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<BugReportReceipt> & { error?: string };
  if (!res.ok || !data.reportCode) {
    return { ok: false, error: data.error || "No pudimos enviar el reporte. Intentá nuevamente." };
  }
  return {
    ok: true,
    receipt: {
      reportCode: data.reportCode,
      appVersion: data.appVersion ?? APP_VERSION,
      createdAt: data.createdAt ?? new Date().toISOString(),
    },
  };
}
