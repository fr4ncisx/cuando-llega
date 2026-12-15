import { existsSync } from "node:fs";
import { resolve } from "node:path";

export interface CliColors {
  green: (text: string) => string;
  red: (text: string) => string;
  dim: (text: string) => string;
  bold: (text: string) => string;
}

export interface ServiceEndpointInfo {
  name: string;
  route: string;
  detail: string;
}

export function createCliColors(enabled = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR): CliColors {
  if (!enabled) {
    return {
      green: (t) => t,
      red: (t) => t,
      dim: (t) => t,
      bold: (t) => t,
    };
  }
  return {
    green: (t) => `\x1b[32m${t}\x1b[0m`,
    red: (t) => `\x1b[31m${t}\x1b[0m`,
    dim: (t) => `\x1b[2m${t}\x1b[0m`,
    bold: (t) => `\x1b[1m${t}\x1b[0m`,
  };
}

export function trimFailureOutput(stdoutText: string, stderrText: string, maxLines = 40): string {
  const combined = [stderrText.trim(), stdoutText.trim()].filter(Boolean).join("\n");
  if (!combined) return "(sin salida adicional)";
  const lines = combined.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length <= maxLines) {
    return lines.join("\n");
  }
  return lines.slice(-maxLines).join("\n");
}

export function runQuietStep(
  label: string,
  cmd: string[],
  cwd: string,
  colors: CliColors = createCliColors(),
): number {
  const startedAt = performance.now();
  const proc = Bun.spawnSync(cmd, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const elapsedMs = Math.round(performance.now() - startedAt);
  const decoder = new TextDecoder();
  const out = proc.stdout ? decoder.decode(proc.stdout) : "";
  const err = proc.stderr ? decoder.decode(proc.stderr) : "";

  if (proc.exitCode === 0) {
    console.log(`${colors.green("✓")} ${label} ${colors.dim(`(${elapsedMs}ms)`)}`);
    return elapsedMs;
  }

  console.error(colors.red(`✗ ${label} falló (código ${proc.exitCode})`));
  console.error(colors.red(trimFailureOutput(out, err)));
  throw new Error(`Step failed (${proc.exitCode}): ${label}`);
}

export function localBinCmd(rootDir: string, bin: string, args: string[]): string[] {
  const exe = process.platform === "win32" ? `${bin}.exe` : bin;
  const binPath = resolve(rootDir, "node_modules", ".bin", exe);
  if (existsSync(binPath)) {
    return [binPath, ...args];
  }
  return ["bunx", bin, ...args];
}

export async function runQuietStepAsync(
  label: string,
  cmd: string[],
  cwd: string,
  colors: CliColors = createCliColors(),
): Promise<number> {
  const startedAt = performance.now();
  const proc = Bun.spawn(cmd, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, exitCode] = await Promise.all([
    proc.stdout ? new Response(proc.stdout).text() : Promise.resolve(""),
    proc.stderr ? new Response(proc.stderr).text() : Promise.resolve(""),
    proc.exited,
  ]);
  const elapsedMs = Math.round(performance.now() - startedAt);

  if (exitCode === 0) {
    console.log(`${colors.green("✓")} ${label} ${colors.dim(`(${elapsedMs}ms)`)}`);
    return elapsedMs;
  }

  console.error(colors.red(`✗ ${label} falló (código ${exitCode})`));
  console.error(colors.red(trimFailureOutput(out, err)));
  throw new Error(`Step failed (${exitCode}): ${label}`);
}

export function classifyRuntimeLine(rawLine: string): "ignore" | "error" | "warn" {
  const clean = rawLine.trim();
  if (!clean) return "ignore";

  if (clean.startsWith("{") && clean.endsWith("}")) {
    try {
      const parsed = JSON.parse(clean) as { level?: string; msg?: string };
      const lvl = parsed.level?.toUpperCase();
      if (lvl === "ERROR" || lvl === "FATAL") return "error";
      if (lvl === "WARN") return "warn";
      if (lvl === "INFO") return "ignore";
    } catch {
    }
  }

  const lower = clean.toLowerCase();
  if (
    lower.includes("error:") ||
    lower.includes("unhandled") ||
    lower.includes("panic:") ||
    lower.includes("fatal") ||
    lower.includes("eaddrinuse") ||
    lower.includes("failed to") ||
    /\s5\d\d\s/.test(lower)
  ) {
    return "error";
  }

  if (
    clean.startsWith("▲ Next.js") ||
    clean.startsWith("- Local:") ||
    clean.startsWith("- Network:") ||
    clean.startsWith("- Environments:") ||
    clean.startsWith("✓ Starting") ||
    clean.startsWith("✓ Ready") ||
    clean.startsWith("○ Compiling") ||
    clean.startsWith("✓ Compiled") ||
    /\bGET\s+\/(api\/health|api\/arrivals)\s+200\b/.test(clean)
  ) {
    return "ignore";
  }

  return "ignore";
}

export function formatRuntimeError(prefix: string, rawLine: string): string {
  if (rawLine.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(rawLine) as { msg?: string; error?: string };
      if (parsed.msg) {
        const suffix = parsed.error ? `: ${parsed.error}` : "";
        return `[${prefix}] ${parsed.msg}${suffix}`;
      }
    } catch {
    }
  }
  return `[${prefix}] ${rawLine.trim()}`;
}

export function renderServicesSummary(
  profileLabel: string,
  services: ServiceEndpointInfo[],
  colors: CliColors = createCliColors(),
): string {
  const count = services.length;
  const header = colors.green(`✓ Entorno ${profileLabel} listo — ${count}/${count} servicios iniciados:`);
  const rows = services.map(
    (s) => `  ${colors.green("•")} ${colors.bold(s.name.padEnd(16))} ${s.route.padEnd(42)} ${colors.dim(s.detail)}`,
  );
  return [header, ...rows].join("\n");
}
