import { readStoredClientHash } from "./client-support";

let cachedFingerprint: string | null = null;

function collectCanvasSignature(): string {
  if (typeof document === "undefined") return "no-dom";
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 32;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "no-2d";
    ctx.textBaseline = "top";
    ctx.font = "14px sans-serif";
    ctx.fillStyle = "#18181b";
    ctx.fillRect(2, 2, 48, 12);
    ctx.fillStyle = "#fafafa";
    ctx.fillText("CuandoLlega", 6, 4);
    return canvas.toDataURL().slice(-48);
  } catch {
    return "canvas-err";
  }
}

export async function getDeviceFingerprint(): Promise<string> {
  if (cachedFingerprint) {
    return cachedFingerprint;
  }
  if (typeof window === "undefined") {
    return "";
  }
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const scr = typeof window.screen !== "undefined" ? window.screen : null;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  const rawSignals = [
    nav?.language ?? "",
    nav?.platform ?? "",
    String(nav?.hardwareConcurrency ?? 0),
    String(scr?.width ?? 0),
    String(scr?.height ?? 0),
    String(scr?.colorDepth ?? 0),
    tz,
    collectCanvasSignature(),
  ].join("|");

  try {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const encoded = new TextEncoder().encode(rawSignals);
      const digest = await crypto.subtle.digest("SHA-256", encoded);
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
      cachedFingerprint = hex;
      return hex;
    }
  } catch {
  }
  return rawSignals.slice(0, 64);
}

export async function buildDeveloperSecurityHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const fp = await getDeviceFingerprint();
  if (fp) {
    headers["X-Device-Fingerprint"] = fp;
  }
  const clientHash = readStoredClientHash();
  if (clientHash) {
    headers["X-Client-Hash"] = clientHash;
  }
  return headers;
}
