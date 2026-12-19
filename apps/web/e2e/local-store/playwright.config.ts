import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  workers: 1,
  timeout: 360_000,
  expect: { timeout: 20_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${process.env.LOCAL_WEB_PORT ?? "6050"}`,
    headless: true,
    trace: "retain-on-failure",
  },
});
