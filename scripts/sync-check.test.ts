import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkVersionSync } from "./sync-check";

describe("version sync enforcement across services and manifests", () => {
  test("passes when all service versions share VYYYYMMDD format", () => {
    const dir = mkdtempSync(join(tmpdir(), "cl-ver-ok-"));
    try {
      mkdirSync(join(dir, "frontend"), { recursive: true });
      mkdirSync(join(dir, "backend", "transit"), { recursive: true });
      mkdirSync(join(dir, "backend", "telemetry-auth"), { recursive: true });
      mkdirSync(join(dir, "docs"), { recursive: true });
      writeFileSync(join(dir, "VERSION"), "V20261208\n");
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "root", version: "V20261208" }));
      writeFileSync(join(dir, "frontend", "package.json"), JSON.stringify({ name: "fe", version: "V20261208" }));
      writeFileSync(join(dir, "backend", "transit", "VERSION"), "V20261208\n");
      writeFileSync(join(dir, "backend", "telemetry-auth", "VERSION"), "V20261208\n");
      writeFileSync(join(dir, "docs", "openapi.yaml"), "openapi: 3.1.0\ninfo:\n  title: API\n  version: V20261208\n");

      expect(() => checkVersionSync(dir)).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("fails when a service package.json uses SemVer instead of VYYYYMMDD", () => {
    const dir = mkdtempSync(join(tmpdir(), "cl-ver-bad-"));
    try {
      mkdirSync(join(dir, "frontend"), { recursive: true });
      writeFileSync(join(dir, "VERSION"), "V20261208\n");
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "root", version: "V20261208" }));
      writeFileSync(join(dir, "frontend", "package.json"), JSON.stringify({ name: "fe", version: "1.0.0" }));

      expect(() => checkVersionSync(dir)).toThrow(/Version drift in frontend\/package\.json/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("fails when openapi.public.json drifts from VERSION or from docs/openapi.yaml paths", () => {
    const dir = mkdtempSync(join(tmpdir(), "cl-ver-pub-"));
    try {
      const specDir = join(dir, "frontend", "src", "app", "developers", "docs");
      mkdirSync(specDir, { recursive: true });
      mkdirSync(join(dir, "docs"), { recursive: true });
      writeFileSync(join(dir, "VERSION"), "V20261208\n");
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "root", version: "V20261208" }));
      writeFileSync(join(dir, "frontend", "package.json"), JSON.stringify({ name: "fe", version: "V20261208" }));
      writeFileSync(join(dir, "docs", "openapi.yaml"), "info:\n  version: V20261208\npaths:\n  /api/v1/arrivals:\n    get: {}\n");

      writeFileSync(join(specDir, "openapi.public.json"), JSON.stringify({ info: { version: "V20261208" }, paths: { "/api/v1/arrivals": {} } }));
      expect(() => checkVersionSync(dir)).not.toThrow();

      writeFileSync(join(specDir, "openapi.public.json"), JSON.stringify({ info: { version: "V19990101" }, paths: {} }));
      expect(() => checkVersionSync(dir)).toThrow(/Version drift in openapi\.public\.json/);

      writeFileSync(join(specDir, "openapi.public.json"), JSON.stringify({ info: { version: "V20261208" }, paths: { "/api/v1/ghost": {} } }));
      expect(() => checkVersionSync(dir)).toThrow(/path missing in docs\/openapi\.yaml/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
