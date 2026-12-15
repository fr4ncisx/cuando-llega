import { existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  classifyRuntimeLine,
  createCliColors,
  formatRuntimeError,
  localBinCmd,
  renderServicesSummary,
  runQuietStep,
  runQuietStepAsync,
  type CliColors,
} from "./cli-ui";
import { validateEnvFiles, withSearchPath, type RuntimeProfile } from "./env-validator";
import { checkDocSync, checkVersionSync } from "./sync-check";

type CommandAction = { kind: "deploy"; profile: RuntimeProfile } | { kind: "down" };

function parseAction(argv: string[]): CommandAction {
  if (argv.includes("--down")) {
    return { kind: "down" };
  }
  const flag = argv.find((arg) => arg.startsWith("--profile="));
  const value = flag?.split("=")[1];
  if (value === "development" || value === "production") {
    return { kind: "deploy", profile: value };
  }
  throw new Error('Indicá "--profile=development", "--profile=production" o "--down".');
}

function buildComposeArgs(rootDir: string, includeDevOverride: boolean, tailArgs: string[]): string[] {
  const args = ["docker", "compose"];
  if (existsSync(resolve(rootDir, ".env"))) {
    args.push("--env-file", ".env");
  }
  args.push("-f", "compose.yaml");
  if (includeDevOverride) {
    args.push("-f", "compose.dev.yaml");
  }
  return [...args, ...tailArgs];
}

function teardownDocker(rootDir: string, includeDevOverride: boolean, colors: CliColors): boolean {
  const proc = Bun.spawnSync(
    buildComposeArgs(rootDir, includeDevOverride, ["down", "-v", "--remove-orphans"]),
    {
      cwd: rootDir,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  if (proc.exitCode === 0) {
    console.log(colors.green("✓ Contenedores Docker y volúmenes eliminados"));
    return true;
  }
  const errText = proc.stderr ? new TextDecoder().decode(proc.stderr).trim() : "";
  console.error(colors.red(`✗ Error al limpiar contenedores Docker: ${errText || `código ${proc.exitCode}`}`));
  return false;
}

async function waitForHealth(url: string, timeoutMs: number, abortSignal: AbortSignal): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (abortSignal.aborted) {
      throw new Error(`Espera cancelada para ${url}`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
    } catch {
    }
    await Bun.sleep(400);
  }
  throw new Error(`Tiempo agotado esperando respuesta saludable en ${url}`);
}

async function pipeFiltered(
  stream: ReadableStream<Uint8Array> | null,
  prefix: string,
  colors: CliColors,
): Promise<void> {
  if (!stream) return;
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const kind = classifyRuntimeLine(line);
      if (kind === "error") {
        console.error(colors.red(formatRuntimeError(prefix, line)));
      } else if (kind === "warn") {
        console.warn(colors.dim(`[${prefix}] ${line.trim()}`));
      }
    }
  }
  if (buffer.length > 0 && classifyRuntimeLine(buffer) === "error") {
    console.error(colors.red(formatRuntimeError(prefix, buffer)));
  }
}

function killProcessTree(proc: Bun.Subprocess): void {
  if (proc.exitCode !== null) return;
  if (process.platform === "win32") {
    Bun.spawnSync(["taskkill", "/PID", String(proc.pid), "/T", "/F"], {
      stdout: "ignore",
      stderr: "ignore",
    });
    return;
  }
  proc.kill("SIGTERM");
}

function spawnManaged(
  name: string,
  cmd: string[],
  cwd: string,
  env: Record<string, string>,
  colors: CliColors,
  onUnexpectedExit: (name: string, code: number) => void,
): Bun.Subprocess {
  const proc = Bun.spawn(cmd, {
    cwd,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  void pipeFiltered(proc.stdout, name, colors);
  void pipeFiltered(proc.stderr, name, colors);
  void proc.exited.then((code) => onUnexpectedExit(name, code));
  return proc;
}

function buildJsCheckTasks(rootDir: string, colors: CliColors): Promise<number>[] {
  const tasks: Promise<number>[] = [
    runQuietStepAsync("Lint scripts raíz", localBinCmd(rootDir, "oxlint", ["--deny-warnings", "scripts"]), rootDir, colors),
    runQuietStepAsync("Tipado TypeScript raíz", localBinCmd(rootDir, "tsc", ["--noEmit", "-p", "tsconfig.json"]), rootDir, colors),
  ];
  const frontendDir = resolve(rootDir, "frontend");
  if (existsSync(resolve(frontendDir, "package.json"))) {
    tasks.push(
      runQuietStepAsync("Lint frontend", localBinCmd(rootDir, "oxlint", ["--deny-warnings", "frontend"]), rootDir, colors),
      runQuietStepAsync(
        "Tipado TypeScript frontend",
        localBinCmd(rootDir, "tsc", ["--noEmit", "-p", resolve(frontendDir, "tsconfig.json")]),
        rootDir,
        colors,
      ),
    );
  }
  return tasks;
}

async function prepareDevGoService(
  service: string,
  outBin: string,
  svcDir: string,
  colors: CliColors,
): Promise<void> {
  await runQuietStepAsync(`Análisis runtime backend/${service}`, ["go", "vet", "./cmd/api"], svcDir, colors);
  await runQuietStepAsync(`Compilación binario ${service}`, ["go", "build", "-o", outBin, "./cmd/api"], svcDir, colors);
}

async function runDevelopment(rootDir: string, env: Record<string, string>, colors: CliColors): Promise<void> {
  const devBinDir = join(tmpdir(), "cuandollega-dev");
  mkdirSync(devBinDir, { recursive: true });
  const ext = process.platform === "win32" ? ".exe" : "";
  const transitBin = join(devBinDir, `transit${ext}`);
  const telemetryBin = join(devBinDir, `telemetry-auth${ext}`);

  const children: Bun.Subprocess[] = [];
  const abortController = new AbortController();
  let shuttingDown = false;
  let cleanedUp = false;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    shuttingDown = true;
    abortController.abort();
    for (const child of children) {
      killProcessTree(child);
    }
    teardownDocker(rootDir, true, colors);
  };

  const onSignal = () => {
    console.log("");
    cleanup();
    process.exit(0);
  };

  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    await Promise.all([
      ...buildJsCheckTasks(rootDir, colors),
      prepareDevGoService("transit", transitBin, resolve(rootDir, "backend", "transit"), colors),
      prepareDevGoService("telemetry-auth", telemetryBin, resolve(rootDir, "backend", "telemetry-auth"), colors),
      runQuietStepAsync(
        "Contenedor PostgreSQL 19 (Docker)",
        buildComposeArgs(rootDir, true, ["up", "-d", "--wait", "postgres"]),
        rootDir,
        colors,
      ),
    ]);

    const frontendPort = env.FRONTEND_PORT || "3000";
    const transitPort = env.TRANSIT_PORT || "8081";
    const telemetryPort = env.TELEMETRY_AUTH_PORT || "8082";
    const pgPort = env.POSTGRES_HOST_PORT || "5433";
    const pgDb = env.POSTGRES_DB || "cuandollega";
    const baseDsn = env.DATABASE_URL ?? "";

    const handleExit = (name: string, code: number) => {
      if (shuttingDown) return;
      console.error(colors.red(`✗ El servicio "${name}" se detuvo inesperadamente (código ${code})`));
      cleanup();
      process.exit(code === 0 ? 1 : code);
    };

    const baseHostEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) baseHostEnv[k] = v;
    }

    children.push(
      spawnManaged(
        "transit",
        [transitBin],
        resolve(rootDir, "backend", "transit"),
        { ...baseHostEnv, ...env, DATABASE_URL: withSearchPath(baseDsn, "transit") },
        colors,
        handleExit,
      ),
    );
    children.push(
      spawnManaged(
        "telemetry-auth",
        [telemetryBin],
        resolve(rootDir, "backend", "telemetry-auth"),
        { ...baseHostEnv, ...env, DATABASE_URL: withSearchPath(baseDsn, "telemetry_auth") },
        colors,
        handleExit,
      ),
    );
    children.push(
      spawnManaged(
        "frontend",
        [process.execPath, "run", "--cwd", "frontend", "dev", "--port", frontendPort],
        rootDir,
        {
          ...baseHostEnv,
          ...env,
          NODE_ENV: "development",
          NEXT_TELEMETRY_DISABLED: "1",
          TRANSIT_SERVICE_URL: `http://127.0.0.1:${transitPort}`,
          TELEMETRY_AUTH_SERVICE_URL: `http://127.0.0.1:${telemetryPort}`,
        },
        colors,
        handleExit,
      ),
    );

    await Promise.all([
      waitForHealth(`http://127.0.0.1:${transitPort}/v1/health`, 30000, abortController.signal),
      waitForHealth(`http://127.0.0.1:${telemetryPort}/v1/health`, 30000, abortController.signal),
      waitForHealth(`http://127.0.0.1:${frontendPort}/api/health`, 60000, abortController.signal),
    ]);

    console.log("");
    console.log(
      renderServicesSummary(
        "development",
        [
          { name: "postgres", route: `postgres://127.0.0.1:${pgPort}/${pgDb}`, detail: "Contenedor Docker" },
          { name: "transit", route: `http://127.0.0.1:${transitPort}/v1/arrivals`, detail: "Salud: /v1/health" },
          { name: "telemetry-auth", route: `http://127.0.0.1:${telemetryPort}/v1/telemetry`, detail: "Salud: /v1/health" },
          { name: "frontend", route: `http://localhost:${frontendPort}`, detail: "Admin: /admin/login · /api/health" },
        ],
        colors,
      ),
    );
    console.log(colors.dim("Presioná Ctrl+C para detener procesos, contenedores y volúmenes."));

    await Promise.all(children.map((c) => c.exited));
  } catch (err) {
    cleanup();
    throw err;
  }
}

async function prepareProdGoService(service: string, svcDir: string, colors: CliColors): Promise<void> {
  await runQuietStepAsync(`Análisis backend/${service}`, ["go", "vet", "./..."], svcDir, colors);
  await runQuietStepAsync(`Compilación backend/${service}`, ["go", "build", "./..."], svcDir, colors);
}

async function runProduction(rootDir: string, env: Record<string, string>, colors: CliColors): Promise<void> {
  const preflightTasks: Promise<unknown>[] = [...buildJsCheckTasks(rootDir, colors)];
  for (const service of ["transit", "telemetry-auth"]) {
    const svcDir = resolve(rootDir, "backend", service);
    if (existsSync(resolve(svcDir, "go.mod"))) {
      preflightTasks.push(prepareProdGoService(service, svcDir, colors));
    }
  }
  await Promise.all(preflightTasks);

  const controller = new AbortController();
  let aborted = false;
  const onAbort = () => {
    if (aborted) return;
    aborted = true;
    controller.abort();
    console.log("");
    teardownDocker(rootDir, false, colors);
    process.exit(130);
  };

  process.once("SIGINT", onAbort);
  process.once("SIGTERM", onAbort);

  try {
    runQuietStep(
      "Build y arranque stack Docker Compose",
      buildComposeArgs(rootDir, false, ["up", "-d", "--build", "--wait"]),
      rootDir,
      colors,
    );

    const frontendPort = env.FRONTEND_PORT || "3000";
    await waitForHealth(`http://127.0.0.1:${frontendPort}/api/health`, 60000, controller.signal);

    process.removeListener("SIGINT", onAbort);
    process.removeListener("SIGTERM", onAbort);

    console.log("");
    console.log(
      renderServicesSummary(
        "production",
        [
          { name: "postgres", route: "red interna docker:5432", detail: "Docker saludable" },
          { name: "transit", route: "red interna docker:8081/v1/arrivals", detail: "Docker saludable" },
          { name: "telemetry-auth", route: "red interna docker:8082/v1/telemetry", detail: "Docker saludable" },
          { name: "frontend", route: `http://localhost:${frontendPort}`, detail: "Admin: /admin/login · /api/health" },
        ],
        colors,
      ),
    );
    console.log(colors.dim('Ejecutá "bun run down" para detener contenedores y eliminar volúmenes.'));
  } catch (err) {
    process.removeListener("SIGINT", onAbort);
    process.removeListener("SIGTERM", onAbort);
    const msg = err instanceof Error ? err.message : String(err);
    console.error(colors.red(`✗ Error en despliegue production: ${msg}`));
    teardownDocker(rootDir, false, colors);
    throw err;
  }
}

async function main(): Promise<void> {
  const colors = createCliColors();
  const rootDir = resolve(import.meta.dir, "..");
  const action = parseAction(Bun.argv.slice(2));

  if (action.kind === "down") {
    const ok = teardownDocker(rootDir, true, colors);
    process.exit(ok ? 0 : 1);
  }

  checkVersionSync(rootDir);
  checkDocSync(rootDir);

  const envCheck = validateEnvFiles(resolve(rootDir, ".env.example"), resolve(rootDir, ".env"), action.profile);
  if (!envCheck.ok) {
    console.error(colors.red("✗ Variables de entorno inválidas:"));
    for (const err of envCheck.errors) {
      console.error(colors.red(`  • ${err}`));
    }
    process.exit(1);
  }
  console.log(colors.green(`✓ Variables .env validadas (${action.profile})`));

  if (action.profile === "development") {
    await runDevelopment(rootDir, envCheck.env, colors);
    return;
  }
  await runProduction(rootDir, envCheck.env, colors);
}

main().catch((err) => {
  const colors = createCliColors();
  const message = err instanceof Error ? err.message : String(err);
  console.error(colors.red(`✗ Despliegue abortado: ${message}`));
  process.exit(1);
});
