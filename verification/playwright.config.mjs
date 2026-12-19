import { defineConfig } from "@playwright/test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const kitDir = process.env.KIT || (process.env.ZON_WS && resolve(process.env.ZON_WS, "zonapp-kit"));
if (!kitDir) throw new Error("Set KIT to an extracted Zonapp Kit or set ZON_WS to the workspace containing zonapp-kit.");
const kit = resolve(appDir, kitDir, "kit.mjs");

export default defineConfig({
  testDir: ".",
  use: { baseURL: "http://127.0.0.1:8082" },
  webServer: [
    {
      command: "go run .",
      env: { ZONAPP_LOCAL_FIXTURE: "1", ZONAPP_LISTEN_ADDR: "127.0.0.1:8081" },
      cwd: appDir,
      url: "http://127.0.0.1:8081/health/ready"
    },
    {
      command: 'node "$KIT_SCRIPT" run openapi.json 8081 8082',
      env: { KIT_SCRIPT: kit },
      cwd: appDir,
      port: 8082
    }
  ]
});
