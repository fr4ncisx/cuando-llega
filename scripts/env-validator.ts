import { existsSync, readFileSync } from "node:fs";

export type RuntimeProfile = "development" | "production";

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  env: Record<string, string>;
}

const SECRET_PREFIX_GUARD = ["KEY", "SECRET", "PASSWORD", "TOKEN", "PIN"];

export function parseEnvContent(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

export function validateEnvMap(
  exampleKeys: string[],
  env: Record<string, string>,
  profile: RuntimeProfile,
): ValidationResult {
  const errors: string[] = [];

  for (const key of exampleKeys) {
    if (!(key in env)) {
      errors.push(`Missing declared variable in .env: ${key}`);
    }
    if (key.startsWith("NEXT_PUBLIC_") && SECRET_PREFIX_GUARD.some((part) => key.includes(part))) {
      errors.push(`Forbidden secret-like NEXT_PUBLIC_ variable: ${key}`);
    }
  }

  for (const key of Object.keys(env)) {
    if (key.startsWith("NEXT_PUBLIC_") && SECRET_PREFIX_GUARD.some((part) => key.includes(part))) {
      errors.push(`Forbidden secret-like NEXT_PUBLIC_ variable: ${key}`);
    }
  }

  const alwaysRequiredNonEmpty = [
    "APP_ENV",
    "CORS_ALLOWED_ORIGIN",
    "POSTGRES_DB",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_HOST_PORT",
    "DATABASE_URL",
    "TRANSIT_PORT",
    "TRANSIT_SERVICE_URL",
    "GPS_STALE_TTL_SECONDS",
    "CARRIER_DATA_MODE",
    "CARRIER_HTTP_TIMEOUT_MS",
    "TELEMETRY_AUTH_PORT",
    "TELEMETRY_AUTH_SERVICE_URL",
    "TELEMETRY_RETENTION_DAYS",
    "TELEMETRY_BATCH_SIZE",
    "TELEMETRY_FLUSH_INTERVAL_MS",
    "TELEMETRY_BUFFER_CAPACITY",
    "JWT_SIGNING_KEY",
    "JWT_ISSUER",
    "JWT_AUDIENCE",
    "OTP_ENCRYPTION_KEY",
    "INTERNAL_SERVICE_TOKEN",
    "FRONTEND_PORT",
    "NEXT_PUBLIC_APP_URL",
    "NEXT_PUBLIC_POLL_INTERVAL_MS",
    "NEXT_PUBLIC_ARRIVALS_CACHE_MAX_AGE_MS",
  ];

  for (const key of alwaysRequiredNonEmpty) {
    if (!env[key] || env[key].trim().length === 0) {
      errors.push(`Required non-empty variable is empty: ${key}`);
    }
  }

  if (env.APP_ENV !== profile) {
    errors.push(`APP_ENV must be "${profile}" when deploying ${profile} profile`);
  }

  if (profile === "development") {
    if (!env.DEV_ADMIN_USER || !env.DEV_ADMIN_PASSWORD) {
      errors.push("DEV_ADMIN_USER and DEV_ADMIN_PASSWORD are required in development");
    }
    if (!env.DEV_OTP_PIN || !/^\d{6}$/.test(env.DEV_OTP_PIN)) {
      errors.push("DEV_OTP_PIN must be a 6-digit numeric string in development");
    }
  }

  if (profile === "production") {
    if (env.CARRIER_DATA_MODE === "simulator") {
      errors.push("CARRIER_DATA_MODE cannot be simulator in production");
    }
    if ((env.JWT_SIGNING_KEY ?? "").length < 32 || (env.JWT_SIGNING_KEY ?? "").startsWith("dev-only-")) {
      errors.push("JWT_SIGNING_KEY must be >= 32 characters without dev-only prefix in production");
    }
    if ((env.OTP_ENCRYPTION_KEY ?? "").length < 32 || (env.OTP_ENCRYPTION_KEY ?? "").startsWith("dev-only-")) {
      errors.push("OTP_ENCRYPTION_KEY must be >= 32 characters without dev-only prefix in production");
    }
    if (
      (env.INTERNAL_SERVICE_TOKEN ?? "").length < 32 ||
      (env.INTERNAL_SERVICE_TOKEN ?? "").startsWith("dev-only-")
    ) {
      errors.push("INTERNAL_SERVICE_TOKEN must be >= 32 characters without dev-only prefix in production");
    }
    if ((env.POSTGRES_PASSWORD ?? "").startsWith("dev-only-")) {
      errors.push("POSTGRES_PASSWORD cannot use dev-only placeholder in production");
    }
    const turnstileSecret = (env.TURNSTILE_SECRET_KEY ?? "").trim();
    if (
      turnstileSecret.length < 16 ||
      turnstileSecret.startsWith("dev-only-") ||
      turnstileSecret === "1x0000000000000000000000000000000AA" ||
      turnstileSecret === "2x0000000000000000000000000000000AA" ||
      turnstileSecret === "3x0000000000000000000000000000000AA"
    ) {
      errors.push("TURNSTILE_SECRET_KEY must be a non-test Cloudflare Turnstile secret in production");
    }
    const turnstileSiteId = (env.NEXT_PUBLIC_TURNSTILE_SITE_ID ?? "").trim();
    if (
      turnstileSiteId.length < 10 ||
      turnstileSiteId.endsWith("00000000000000000000AA") ||
      turnstileSiteId.endsWith("00000000000000000000AB") ||
      turnstileSiteId.endsWith("00000000000000000000FF")
    ) {
      errors.push("NEXT_PUBLIC_TURNSTILE_SITE_ID must be a non-test Cloudflare Turnstile sitekey in production");
    }
  }

  if (env.CARRIER_DATA_MODE === "live") {
    for (const key of [
      "ETACER_PULL_URL",
      "ETACER_API_KEY",
      "ETACER_WEBHOOK_SECRET",
      "FLUVIALES_PULL_URL",
      "FLUVIALES_API_KEY",
      "FLUVIALES_WEBHOOK_SECRET",
    ]) {
      if (!env[key] || env[key].trim().length === 0) {
        errors.push(`Live carrier mode requires non-empty ${key}`);
      }
    }
  }

  return { ok: errors.length === 0, errors, env };
}

export function withSearchPath(dsn: string, schema: string): string {
  if (dsn.includes("search_path=")) {
    return dsn;
  }
  const sep = dsn.includes("?") ? "&" : "?";
  return `${dsn}${sep}search_path=${schema}`;
}

export function validateEnvFiles(
  examplePath: string,
  envPath: string,
  profile: RuntimeProfile,
): ValidationResult {
  if (!existsSync(examplePath)) {
    return { ok: false, errors: [`Missing template file: ${examplePath}`], env: {} };
  }
  if (!existsSync(envPath)) {
    return { ok: false, errors: [`Missing required .env file at ${envPath}`], env: {} };
  }
  const exampleMap = parseEnvContent(readFileSync(examplePath, "utf8"));
  const envMap = parseEnvContent(readFileSync(envPath, "utf8"));
  return validateEnvMap(Object.keys(exampleMap), envMap, profile);
}
