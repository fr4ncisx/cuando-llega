import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createCliColors, localBinCmd, runQuietStepAsync } from "./cli-ui";
import { checkDocSync, checkVersionSync } from "./sync-check";

async function main(): Promise<void> {
  const colors = createCliColors();
  const rootDir = resolve(import.meta.dir, "..");
  checkVersionSync(rootDir);
  checkDocSync(rootDir);
  console.log(colors.green("✓ Sincronía de versiones y docs verificada"));

  const tasks: Promise<number>[] = [
    runQuietStepAsync("Lint scripts raíz", localBinCmd(rootDir, "oxlint", ["--deny-warnings", "scripts"]), rootDir, colors),
    runQuietStepAsync("Tipado TypeScript raíz", localBinCmd(rootDir, "tsc", ["--noEmit", "-p", "tsconfig.json"]), rootDir, colors),
    runQuietStepAsync("Tests scripts raíz", [process.execPath, "test", "scripts"], rootDir, colors),
    runQuietStepAsync(
      "Validación Compose prod",
      ["docker", "compose", "--env-file", ".env.example", "-f", "compose.yaml", "config", "--quiet"],
      rootDir,
      colors,
    ),
    runQuietStepAsync(
      "Validación Compose dev",
      ["docker", "compose", "--env-file", ".env.example", "-f", "compose.yaml", "-f", "compose.dev.yaml", "config", "--quiet"],
      rootDir,
      colors,
    ),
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

  for (const service of ["transit", "telemetry-auth"]) {
    const svcDir = resolve(rootDir, "backend", service);
    if (existsSync(resolve(svcDir, "go.mod"))) {
      tasks.push(runQuietStepAsync(`Análisis go vet (${service})`, ["go", "vet", "./..."], svcDir, colors));
    }
  }

  await Promise.all(tasks);
  console.log(colors.green("✓ Todas las verificaciones pasaron correctamente."));
}

main().catch((err) => {
  const colors = createCliColors();
  const message = err instanceof Error ? err.message : String(err);
  console.error(colors.red(`✗ Verificación fallida: ${message}`));
  process.exit(1);
});
