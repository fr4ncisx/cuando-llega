const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "0.0.0.0", "developers.localhost"]);

function normalizeProtocol(raw: string | null | undefined, fallback: "http:" | "https:" = "https:"): "http:" | "https:" {
  const first = (raw ?? "").split(",")[0]?.trim().toLowerCase().replace(/:$/, "") ?? "";
  if (first === "http") return "http:";
  if (first === "https") return "https:";
  return fallback;
}

export function resolveTrustedProtocol(
  forwardedProto: string | null | undefined,
  fallbackProtocol: string,
): "http:" | "https:" {
  return normalizeProtocol(forwardedProto, normalizeProtocol(fallbackProtocol, "https:"));
}

function parseCandidateHost(raw: string | null | undefined): { host: string; hostname: string } | null {
  const first = (raw ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  if (!first || first.length > 253 || /[\s\\/@?#]/.test(first)) {
    return null;
  }
  try {
    const parsed = new URL(`http://${first}`);
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      return null;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!hostname) return null;
    return { host: first, hostname };
  } catch {
    return null;
  }
}

function expandAllowedHostnames(allowedOriginUrls: readonly (string | undefined)[]): {
  hostnames: Set<string>;
  primaryHost: string | null;
} {
  const hostnames = new Set<string>();
  let primaryHost: string | null = null;
  for (const rawUrl of allowedOriginUrls) {
    const trimmed = rawUrl?.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
      const host = parsed.hostname.toLowerCase();
      if (!host) continue;
      if (!primaryHost) {
        primaryHost = parsed.host.toLowerCase();
      }
      const base = host.replace(/^(?:developers|www)\./, "");
      hostnames.add(host);
      hostnames.add(base);
      hostnames.add(`www.${base}`);
      hostnames.add(`developers.${base}`);
    } catch {
    }
  }
  return { hostnames, primaryHost };
}

export function resolveTrustedRequestHost(
  forwardedHost: string | null | undefined,
  hostHeader: string | null | undefined,
  fallbackHost: string,
  allowedOriginUrls: readonly (string | undefined)[] = [],
): string {
  const { hostnames, primaryHost } = expandAllowedHostnames(allowedOriginUrls);
  const forwarded = parseCandidateHost(forwardedHost);
  const host = parseCandidateHost(hostHeader);
  const fallback = parseCandidateHost(fallbackHost);

  const isTrusted = (candidate: { host: string; hostname: string }): boolean => {
    if (hostnames.size === 0) {
      return LOOPBACK_HOSTNAMES.has(candidate.hostname);
    }
    return hostnames.has(candidate.hostname);
  };

  if (forwarded && isTrusted(forwarded)) return forwarded.host;
  if (host && hostnames.size === 0) return host.host;
  if (host && isTrusted(host)) return host.host;
  if (host && LOOPBACK_HOSTNAMES.has(host.hostname)) return host.host;
  if (primaryHost) return primaryHost;
  if (fallback) return fallback.host;
  return "localhost";
}

export function isDevelopersHost(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return false;
  const hostname = hostHeader.split(":")[0]?.trim().toLowerCase() ?? "";
  return hostname === "developers" || hostname.startsWith("developers.");
}

export function buildDevelopersOrigin(rawOriginOrHost: string, protocol = "https:"): string {
  const trimmed = rawOriginOrHost.trim();
  const safeProtocol = normalizeProtocol(protocol, "https:");
  if (!trimmed) return "https://developers.localhost";
  let parsed: URL;
  try {
    parsed = trimmed.includes("://") ? new URL(trimmed) : new URL(`${safeProtocol}//${trimmed}`);
  } catch {
    return "https://developers.localhost";
  }
  const outProtocol = normalizeProtocol(parsed.protocol, safeProtocol);
  const host = parsed.hostname.toLowerCase();
  if (host.startsWith("developers.")) {
    return `${outProtocol}//${host}${parsed.port ? `:${parsed.port}` : ""}`;
  }
  const baseHost = host === "127.0.0.1" || host === "0.0.0.0" ? "localhost" : host.replace(/^www\./, "");
  const portPart = parsed.port ? `:${parsed.port}` : "";
  return `${outProtocol}//developers.${baseHost}${portPart}`;
}

export function buildPassengerOrigin(rawOriginOrHost: string, protocol = "https:"): string {
  const trimmed = rawOriginOrHost.trim();
  const safeProtocol = normalizeProtocol(protocol, "https:");
  if (!trimmed) return "/";
  let parsed: URL;
  try {
    parsed = trimmed.includes("://") ? new URL(trimmed) : new URL(`${safeProtocol}//${trimmed}`);
  } catch {
    return "/";
  }
  const outProtocol = normalizeProtocol(parsed.protocol, safeProtocol);
  const host = parsed.hostname.toLowerCase();
  if (!host.startsWith("developers.")) {
    return `${outProtocol}//${host}${parsed.port ? `:${parsed.port}` : ""}`;
  }
  const baseHost = host.slice("developers.".length) || "localhost";
  const portPart = parsed.port ? `:${parsed.port}` : "";
  return `${outProtocol}//${baseHost}${portPart}`;
}

const SAFE_PASSENGER_RETURN_PATH_RE = /^\/(?:|info|map|alerts|schedules|privacy|report)$/;

export function isSafePassengerReturnPath(rawPath: string | null | undefined): rawPath is string {
  if (!rawPath) return false;
  return SAFE_PASSENGER_RETURN_PATH_RE.test(rawPath);
}

export function resolveDevelopersReturnUrl(
  currentOrigin: string,
  referrer: string | null | undefined,
  fromPath?: string | null,
): string {
  const passengerOrigin = buildPassengerOrigin(currentOrigin);
  if (isSafePassengerReturnPath(fromPath)) {
    return `${passengerOrigin}${fromPath === "/" ? "" : fromPath}`;
  }
  if (!referrer) return passengerOrigin;
  try {
    const refUrl = new URL(referrer);
    const passUrl = new URL(passengerOrigin);
    const sameLoopback =
      passUrl.hostname === "localhost" &&
      refUrl.hostname === "127.0.0.1" &&
      refUrl.protocol === passUrl.protocol &&
      refUrl.port === passUrl.port;
    if (!isDevelopersHost(refUrl.host) && (refUrl.origin === passUrl.origin || sameLoopback)) {
      return refUrl.toString();
    }
  } catch {
  }
  return passengerOrigin;
}
