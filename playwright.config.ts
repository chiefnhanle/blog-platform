import { defineConfig, devices } from "@playwright/test";

// End-to-end tests against the local dev server (Vite + Workers runtime, local D1/R2).
// Uses .dev.vars: ADMIN_PASSWORD and Cloudflare's always-pass Turnstile test keys.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false, // tests share one local database
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npm run dev -- --port 5173 --strictPort",
    url: "http://localhost:5173/api/profile",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
