import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./local-chat",
  outputDir: fileURLToPath(
    new URL("../../../.e2e/local-chat-evidence/playwright", import.meta.url)
  ),
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  use: {
    actionTimeout: 20_000,
    baseURL: process.env.LOCAL_CHAT_URL ?? "http://127.0.0.1:7350",
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
});
