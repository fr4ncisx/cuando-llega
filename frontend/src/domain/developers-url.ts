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
