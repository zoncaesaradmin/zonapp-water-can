import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const configuredKit = process.env.KIT || (process.env.ZON_WS && resolve(process.env.ZON_WS, "zonapp-kit"));
if (!configuredKit) throw new Error("Set KIT to an extracted Zonapp Kit or set ZON_WS to the workspace containing zonapp-kit.");
const kitDir = resolve(appDir, configuredKit);
const fixtureCases = existsSync(resolve(kitDir, "fixture-picker.mjs"));
const port = fixtureCases ? process.env.ZONAPP_PREVIEW_PORT || "8082" : "8082";
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: ".",
  metadata: { fixtureCases },
  use: { baseURL },
  webServer: fixtureCases ? {
    command: "make preview",
    env: { KIT: kitDir, ZONAPP_PREVIEW_PORT: port },
    cwd: appDir,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    url: `${baseURL}/api/app/v1/auth/session`
  } : [
    {
      command: "make run",
      env: { KIT: kitDir, ZONAPP_LOCAL_FIXTURE: "1", ZONAPP_LISTEN_ADDR: "127.0.0.1:8081" },
      cwd: appDir,
      url: "http://127.0.0.1:8081/health/ready"
    },
    {
      command: 'node "$KIT_SCRIPT" run openapi.json 8081 8082',
      env: { KIT_SCRIPT: resolve(kitDir, "kit.mjs") },
      cwd: appDir,
      port: 8082
    }
  ]
});
