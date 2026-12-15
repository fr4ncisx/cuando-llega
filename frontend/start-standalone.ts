import { cpSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

const rootDir = import.meta.dirname;
const standaloneRoot = resolve(rootDir, ".next", "standalone");
const nestedServer = resolve(standaloneRoot, "frontend", "server.js");
const flatServer = resolve(standaloneRoot, "server.js");
const serverScript = existsSync(nestedServer) ? nestedServer : flatServer;
const serverDir = dirname(serverScript);

const publicSrc = resolve(rootDir, "public");
const publicDst = resolve(serverDir, "public");
const staticSrc = resolve(rootDir, ".next", "static");
const staticDst = resolve(serverDir, ".next", "static");

if (existsSync(publicSrc) && !existsSync(publicDst)) {
  cpSync(publicSrc, publicDst, { recursive: true });
}
if (existsSync(staticSrc) && !existsSync(staticDst)) {
  cpSync(staticSrc, staticDst, { recursive: true });
}

const proc = Bun.spawnSync(["node", serverScript], {
  cwd: serverDir,
  stdout: "inherit",
  stderr: "inherit",
  env: {
    ...process.env,
    PORT: process.env.PORT || "3000",
    HOSTNAME: process.env.HOSTNAME || "::",
  },
});

process.exit(proc.exitCode ?? 0);
