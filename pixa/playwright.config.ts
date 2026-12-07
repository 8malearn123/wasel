import { defineConfig, devices } from '@playwright/test';

// One server per checkout. Agents and people running the tests in several
// worktrees at once each pick their own port (PIXA_E2E_PORT): with one fixed
// port, reuseExistingServer would run a second checkout's tests against the
// first one's build.
const PORT = Number(process.env.PIXA_E2E_PORT ?? 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

// Runs against the real build output (../dist, from `npm run build:all` at the
// repo root), served with vercel.json's routing by scripts/check-routing.mjs.
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    // v2's service worker would answer requests the tests route or count, from
    // its cache. Only tests/e2e/pwa.spec.ts lets it in.
    serviceWorkers: 'block',
    // A visitor who has answered the demo's welcome, which shows once per
    // browser (src/app/session-root.tsx). tests/e2e/entry.spec.ts opens
    // without it.
    storageState: { cookies: [], origins: [{ origin: BASE_URL, localStorage: [{ name: 'pixa2:demo:welcomed', value: '1' }] }] },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: `node scripts/check-routing.mjs --serve --port ${PORT}`,
    url: `${BASE_URL}/v2/`,
    reuseExistingServer: !process.env.CI,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
