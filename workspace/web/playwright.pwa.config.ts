import { defineConfig } from '@playwright/test';

/**
 * Installable-app (PWA) checks on a real production build: service workers only run in production builds, so this
 * builds the app and serves it with `vite preview` on :4699, talking to the local dev API on :3100 (start it first).
 *   npx playwright test -c playwright.pwa.config.ts
 */
export default defineConfig({
  testDir: './e2e-pwa',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4699', channel: 'chrome', headless: true, viewport: { width: 1280, height: 860 }, serviceWorkers: 'allow' },
  webServer: {
    command: 'npx vite build --mode production && npx vite preview --port 4699 --strictPort',
    url: 'http://localhost:4699',
    timeout: 180_000,
    reuseExistingServer: false,
    env: { VITE_API_URL: 'http://localhost:3100/api', MSYS_NO_PATHCONV: '1', MSYS2_ENV_CONV_EXCL: 'VITE_API_URL' },
  },
});
