import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
  },
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
    },
  },
  projects: [
    {
      name: "mobile-chromium",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: {
    command: "bun run start",
    url: "http://127.0.0.1:3100/",
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      PORT: "3100",
      APP_ENV: "development",
      TRANSIT_SERVICE_URL: "http://127.0.0.1:8081",
      TELEMETRY_AUTH_SERVICE_URL: "http://127.0.0.1:8082",
    },
  },
});
