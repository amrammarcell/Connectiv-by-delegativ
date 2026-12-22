import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { assertNotProductionDb } from "./tests/helpers/production-db";

// Test end-to-end (npm run test:e2e), terpisah dari `npm test`.
// Berjalan terhadap dev server lokal di port 3006 dan project Supabase
// khusus test dari .env.test.local (atau env CI), tidak pernah produksi. Akun: QA Owner + CS di workspace demo
// (npm run seed:test), lihat tests/e2e/env.ts.
// loadEnvFile tidak menimpa nilai yang sudah ada, jadi .env.test.local menang;
// dev server dari `webServer` mewarisi env proses ini.
if (existsSync(".env.test.local")) process.loadEnvFile(".env.test.local");
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
assertNotProductionDb(process.env.NEXT_PUBLIC_SUPABASE_URL);

const PORT = Number(process.env.E2E_PORT ?? 3006);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  // Semua test memakai workspace yang sama; berurutan supaya stabil.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL,
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "desktop",
      testIgnore: /mobile\.spec\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile",
      testMatch: /mobile\.spec\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Pixel 7"] },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npm run dev -- --port ${PORT}`,
        url: `${baseURL}/api/health`,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
        stdout: "ignore",
        stderr: "pipe",
      },
});
