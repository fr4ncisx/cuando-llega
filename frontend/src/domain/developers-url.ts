export function isDevelopersHost(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return false;
  const hostname = hostHeader.split(":")[0]?.trim().toLowerCase() ?? "";
  return hostname === "developers" || hostname.startsWith("developers.");
}

export function buildDevelopersOrigin(rawOriginOrHost: string, protocol = "https:"): string {
  const trimmed = rawOriginOrHost.trim();
  if (!trimmed) return "https://developers.localhost";
  let parsed: URL;
  try {
    parsed = trimmed.includes("://") ? new URL(trimmed) : new URL(`${protocol}//${trimmed}`);
  } catch {
    return "https://developers.localhost";
  }
  const host = parsed.hostname.toLowerCase();
  if (host.startsWith("developers.")) {
    return parsed.origin;
  }
  const baseHost = host === "127.0.0.1" || host === "0.0.0.0" ? "localhost" : host.replace(/^www\./, "");
  const portPart = parsed.port ? `:${parsed.port}` : "";
  return `${parsed.protocol}//developers.${baseHost}${portPart}`;
}

export function buildPassengerOrigin(rawOriginOrHost: string, protocol = "https:"): string {
  const trimmed = rawOriginOrHost.trim();
  if (!trimmed) return "/";
  let parsed: URL;
  try {
    parsed = trimmed.includes("://") ? new URL(trimmed) : new URL(`${protocol}//${trimmed}`);
  } catch {
    return "/";
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.startsWith("developers.")) {
    return parsed.origin;
  }
  const baseHost = host.slice("developers.".length) || "localhost";
  const portPart = parsed.port ? `:${parsed.port}` : "";
  return `${parsed.protocol}//${baseHost}${portPart}`;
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
