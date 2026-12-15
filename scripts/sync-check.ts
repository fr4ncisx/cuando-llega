import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnvContent } from "./env-validator";

const DATE_VERSION_REGEX = /^V\d{8}(\.\d+)?$/;

export function checkVersionSync(rootDir: string): void {
  const rootVersion = readFileSync(resolve(rootDir, "VERSION"), "utf8").trim();
  if (!DATE_VERSION_REGEX.test(rootVersion)) {
    throw new Error(`Invalid VERSION format "${rootVersion}". Expected VYYYYMMDD or VYYYYMMDD.N`);
  }

  const rootPkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8")) as { version?: string };
  if (rootPkg.version !== rootVersion) {
    throw new Error(`Version drift in package.json: "${rootPkg.version}" != "${rootVersion}"`);
  }

  const frontendPkgPath = resolve(rootDir, "frontend", "package.json");
  if (existsSync(frontendPkgPath)) {
    const frontendPkg = JSON.parse(readFileSync(frontendPkgPath, "utf8")) as { version?: string };
    if (frontendPkg.version !== rootVersion) {
      throw new Error(`Version drift in frontend/package.json: "${frontendPkg.version}" != "${rootVersion}"`);
    }
  }

  for (const service of ["transit", "telemetry-auth"]) {
    const svcVersionPath = resolve(rootDir, "backend", service, "VERSION");
    if (existsSync(svcVersionPath)) {
      const svcVersion = readFileSync(svcVersionPath, "utf8").trim();
      if (svcVersion !== rootVersion) {
        throw new Error(`Version drift in backend/${service}/VERSION: "${svcVersion}" != "${rootVersion}"`);
      }
    }
  }

  const openapiPath = resolve(rootDir, "docs", "openapi.yaml");
  const openapiText = existsSync(openapiPath) ? readFileSync(openapiPath, "utf8") : null;
  if (openapiText !== null) {
    const match = openapiText.match(/^\s*version:\s*(\S+)\s*$/m);
    if (!match || match[1] !== rootVersion) {
      throw new Error(`Version drift in docs/openapi.yaml: "${match?.[1] ?? "missing"}" != "${rootVersion}"`);
    }
  }

  const publicSpecPath = resolve(rootDir, "frontend", "src", "app", "developers", "docs", "openapi.public.json");
  if (existsSync(publicSpecPath)) {
    const publicSpec = JSON.parse(readFileSync(publicSpecPath, "utf8")) as {
      info?: { version?: string };
      paths?: Record<string, unknown>;
    };
    if (publicSpec.info?.version !== rootVersion) {
      throw new Error(`Version drift in openapi.public.json: "${publicSpec.info?.version}" != "${rootVersion}"`);
    }
    if (openapiText !== null) {
      for (const path of Object.keys(publicSpec.paths ?? {})) {
        if (!openapiText.includes(`  ${path}:`)) {
          throw new Error(`openapi.public.json path missing in docs/openapi.yaml: ${path}`);
        }
      }
    }
  }
}

export function checkDocSync(rootDir: string): void {
  const examplePath = resolve(rootDir, ".env.example");
  const exampleKeys = Object.keys(parseEnvContent(readFileSync(examplePath, "utf8")));
  for (const key of exampleKeys) {
    if (key.startsWith("NEXT_PUBLIC_") && ["KEY", "SECRET", "PASSWORD", "TOKEN", "PIN"].some((p) => key.includes(p))) {
      throw new Error(`Unsafe NEXT_PUBLIC_ key in .env.example: ${key}`);
    }
  }

  const prdPath = resolve(rootDir, "docs", "PRD.md");
  if (existsSync(prdPath)) {
    const prdText = readFileSync(prdPath, "utf8");
    const markerStart = "### Catálogo maestro 1:1 con `.env.example`";
    const markerEnd = "### Regla de sincronización";
    if (!prdText.includes(markerStart) || !prdText.includes(markerEnd)) {
      throw new Error("PRD env sync section missing");
    }
    const section = prdText.split(markerStart)[1]?.split(markerEnd)[0] ?? "";
    const prdKeys = Array.from(section.matchAll(/^\|\s*`([A-Z0-9_]+)`\s*\|/gm), (m) => m[1] ?? "");
    const missing = exampleKeys.filter((k) => !prdKeys.includes(k));
    const extra = prdKeys.filter((k) => !exampleKeys.includes(k));
    if (missing.length > 0 || extra.length > 0) {
      throw new Error(`PRD/.env.example drift detected. Missing: [${missing.join(",")}], Extra: [${extra.join(",")}]`);
    }
  }
}
