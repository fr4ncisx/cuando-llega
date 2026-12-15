import { describe, expect, test } from "bun:test";
import { parseEnvContent, validateEnvMap, withSearchPath } from "./env-validator";

const BASE_EXAMPLE_KEYS = [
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
  "ETACER_PULL_URL",
  "ETACER_API_KEY",
  "ETACER_WEBHOOK_SECRET",
  "FLUVIALES_PULL_URL",
  "FLUVIALES_API_KEY",
  "FLUVIALES_WEBHOOK_SECRET",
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
  "DEV_ADMIN_USER",
  "DEV_ADMIN_PASSWORD",
  "DEV_OTP_PIN",
  "TURNSTILE_SECRET_KEY",
  "FRONTEND_PORT",
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_POLL_INTERVAL_MS",
  "NEXT_PUBLIC_ARRIVALS_CACHE_MAX_AGE_MS",
  "NEXT_PUBLIC_TURNSTILE_SITE_ID",
];

function buildValidEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    APP_ENV: "development",
    CORS_ALLOWED_ORIGIN: "http://localhost:3000",
    POSTGRES_DB: "cuandollega",
    POSTGRES_USER: "cuandollega",
    POSTGRES_PASSWORD: "dev-only-change-me",
    POSTGRES_HOST_PORT: "5433",
    DATABASE_URL: "postgres://cuandollega:dev-only-change-me@localhost:5433/cuandollega?sslmode=disable",
    TRANSIT_PORT: "8081",
    TRANSIT_SERVICE_URL: "http://localhost:8081",
    GPS_STALE_TTL_SECONDS: "90",
    CARRIER_DATA_MODE: "simulator",
    CARRIER_HTTP_TIMEOUT_MS: "2500",
    ETACER_PULL_URL: "",
    ETACER_API_KEY: "",
    ETACER_WEBHOOK_SECRET: "",
    FLUVIALES_PULL_URL: "",
    FLUVIALES_API_KEY: "",
    FLUVIALES_WEBHOOK_SECRET: "",
    TELEMETRY_AUTH_PORT: "8082",
    TELEMETRY_AUTH_SERVICE_URL: "http://localhost:8082",
    TELEMETRY_RETENTION_DAYS: "90",
    TELEMETRY_BATCH_SIZE: "100",
    TELEMETRY_FLUSH_INTERVAL_MS: "500",
    TELEMETRY_BUFFER_CAPACITY: "2048",
    JWT_SIGNING_KEY: "dev-only-unsafe-replace-with-min-32-byte-secret",
    JWT_ISSUER: "cuandollega-api",
    JWT_AUDIENCE: "cuandollega-admin",
    OTP_ENCRYPTION_KEY: "dev-only-unsafe-replace-with-32-byte-aes-key",
    INTERNAL_SERVICE_TOKEN: "dev-only-unsafe-replace-with-min-32-byte-internal-token",
    DEV_ADMIN_USER: "admin",
    DEV_ADMIN_PASSWORD: "dev-only-change-me",
    DEV_OTP_PIN: "123456",
    TURNSTILE_SECRET_KEY: "dev-only-turnstile-test-secret",
    FRONTEND_PORT: "3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NEXT_PUBLIC_POLL_INTERVAL_MS: "180000",
    NEXT_PUBLIC_ARRIVALS_CACHE_MAX_AGE_MS: "300000",
    NEXT_PUBLIC_TURNSTILE_SITE_ID: "",
    ...overrides,
  };
}

describe("env-validator fail-fast rules", () => {
  test("accepts complete development environment", () => {
    const res = validateEnvMap(BASE_EXAMPLE_KEYS, buildValidEnv(), "development");
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  test("rejects missing declared key fail-fast", () => {
    const env = buildValidEnv();
    delete env.JWT_ISSUER;
    const res = validateEnvMap(BASE_EXAMPLE_KEYS, env, "development");
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes("JWT_ISSUER"))).toBe(true);
  });

  test("rejects dev-only secrets and simulator mode in production", () => {
    const env = buildValidEnv({ APP_ENV: "production" });
    const res = validateEnvMap(BASE_EXAMPLE_KEYS, env, "production");
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes("simulator"))).toBe(true);
    expect(res.errors.some((e) => e.includes("JWT_SIGNING_KEY"))).toBe(true);
    expect(res.errors.some((e) => e.includes("POSTGRES_PASSWORD"))).toBe(true);
    expect(res.errors.some((e) => e.includes("TURNSTILE_SECRET_KEY"))).toBe(true);
    expect(res.errors.some((e) => e.includes("INTERNAL_SERVICE_TOKEN"))).toBe(true);
    expect(res.errors.some((e) => e.includes("NEXT_PUBLIC_TURNSTILE_SITE_ID"))).toBe(true);
  });

  test("accepts hardened production environment with schedule_only", () => {
    const env = buildValidEnv({
      APP_ENV: "production",
      CARRIER_DATA_MODE: "schedule_only",
      POSTGRES_PASSWORD: "strong-random-db-password-2026",
      JWT_SIGNING_KEY: "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8",
      OTP_ENCRYPTION_KEY: "z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4j3i2",
      INTERNAL_SERVICE_TOKEN: "m1n2o3p4q5r6s7t8u9v0w1x2y3z4a5b6c7d8",
      TURNSTILE_SECRET_KEY: "0x4AAAAAAA_prod_secret_turnstile_2026",
      NEXT_PUBLIC_TURNSTILE_SITE_ID: "0x4AAAAAAA_prod_site_id_2026",
    });
    const res = validateEnvMap(BASE_EXAMPLE_KEYS, env, "production");
    expect(res.ok).toBe(true);
  });

  test("rejects secret-like NEXT_PUBLIC_ variable", () => {
    const env = buildValidEnv({ NEXT_PUBLIC_API_SECRET: "leaked" });
    const res = validateEnvMap(BASE_EXAMPLE_KEYS, env, "development");
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes("NEXT_PUBLIC_API_SECRET"))).toBe(true);
  });

  test("parses env lines cleanly ignoring blanks", () => {
    const parsed = parseEnvContent("APP_ENV=development\n\nEMPTY_VAL=\n");
    expect(parsed.APP_ENV).toBe("development");
    expect(parsed.EMPTY_VAL).toBe("");
  });

  test("appends schema search_path safely to postgres DSN", () => {
    expect(withSearchPath("postgres://u:p@localhost:5433/db?sslmode=disable", "transit")).toBe(
      "postgres://u:p@localhost:5433/db?sslmode=disable&search_path=transit",
    );
    expect(withSearchPath("postgres://u:p@localhost:5433/db", "telemetry_auth")).toBe(
      "postgres://u:p@localhost:5433/db?search_path=telemetry_auth",
    );
  });
});
