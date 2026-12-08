import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 4173);
const baseURL = `http://localhost:${PORT}`;
const OFFLINE = /offline\.spec\.ts$/;

export default defineConfig({
  testDir: 'e2e',
  globalTeardown: './e2e/seed-guard.ts', // fails the run if a real cron tick replaced the seeded rows
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? undefined : 4, // 8 default workers x 4 projects beside vite preview starved this Mac (2026-10-20)
  reporter: process.env.CI ? 'github' : 'list',
  // The production build registers public/sw.js; a controlling worker would hide requests from page.route stubs and
  // pinTime, so every project blocks it except `offline`, which runs only offline.spec.ts (Chromium).
  use: { baseURL, trace: 'retain-on-failure', serviceWorkers: 'block' },
  projects: [
    { name: 'phone', testIgnore: OFFLINE, use: { ...devices['iPhone 15'] } },
    {
      name: 'laptop',
      testIgnore: OFFLINE,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'wall',
      testIgnore: OFFLINE,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } },
    },
    { name: 'tz', testIgnore: OFFLINE, use: { ...devices['Desktop Chrome'], timezoneId: 'America/Los_Angeles' } },
    { name: 'offline', testMatch: OFFLINE, use: { ...devices['Desktop Chrome'], serviceWorkers: 'allow' } },
  ],
  webServer: {
    command: `pnpm exec vite preview --port ${PORT} --strictPort`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
