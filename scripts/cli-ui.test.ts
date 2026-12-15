import { describe, expect, test } from "bun:test";
import {
  classifyRuntimeLine,
  createCliColors,
  formatRuntimeError,
  renderServicesSummary,
  trimFailureOutput,
} from "./cli-ui";

describe("cli-ui concise logs and summary", () => {
  test("ignores noisy startup info and catches real JSON and Next.js errors", () => {
    expect(classifyRuntimeLine('{"time":"2026-12-08","level":"INFO","msg":"transit listening"}')).toBe("ignore");
    expect(classifyRuntimeLine('{"time":"2026-12-08","level":"ERROR","msg":"db down","error":"timeout"}')).toBe("error");
    expect(classifyRuntimeLine("▲ Next.js 16.5.1 (Turbopack)")).toBe("ignore");
    expect(classifyRuntimeLine("Error: listen EADDRINUSE: address already in use")).toBe("error");
    expect(formatRuntimeError("transit", '{"level":"ERROR","msg":"bind failed","error":"port 8081"}')).toBe(
      "[transit] bind failed: port 8081",
    );
  });

  test("renders coherent service count with routes and ports", () => {
    const plain = createCliColors(false);
    const out = renderServicesSummary(
      "development",
      [
        { name: "postgres", route: "postgres://127.0.0.1:5433/cuandollega", detail: "Docker saludable" },
        { name: "transit", route: "http://127.0.0.1:8081/v1/arrivals", detail: "Salud: /v1/health" },
        { name: "telemetry-auth", route: "http://127.0.0.1:8082/v1/telemetry", detail: "Salud: /v1/health" },
        { name: "frontend", route: "http://127.0.0.1:3000", detail: "Admin: /admin/login" },
      ],
      plain,
    );
    expect(out).toContain("4/4 servicios iniciados");
    expect(out).toContain("http://127.0.0.1:8081/v1/arrivals");
    expect(out).toContain("http://127.0.0.1:3000");
  });

  test("highlights ANSI green and red when color output is enabled", () => {
    const ansi = createCliColors(true);
    expect(ansi.green("ok")).toBe("\x1b[32mok\x1b[0m");
    expect(ansi.red("fail")).toBe("\x1b[31mfail\x1b[0m");
    expect(trimFailureOutput("line1\nline2", "errLine")).toContain("errLine");
  });
});
