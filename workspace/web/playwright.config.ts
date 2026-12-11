import { defineConfig } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Browser end-to-end tests for AURIC Workspace: the real web app in Chrome, talking to the real API, on a throw-away
 * database (`auric_workspace_e2e`, recreated empty on every run by e2e/reset-db.mjs). Nothing is mocked, and the
 * dev database and dev file storage are never touched.
 *
 *   npm run e2e            (from workspace/web; needs PostgreSQL on localhost and backend/.env)
 *
 * API on :3399, web app on :4599, uploaded files on Cloudflare R2 under `workspace-e2e/` (E2E_STORAGE=local: a temp folder).
 */
const API_PORT = 3399;
const WEB_PORT = 4599;
export const E2E_DB = 'auric_workspace_e2e';

const backendEnv = Object.fromEntries(
  fs
    .readFileSync(path.join(__dirname, '../backend/.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]),
);
const onE2eDb = (url: string) => url.replace(/\/[^/?]+(\?|$)/, `/${E2E_DB}$1`);

/**
 * E2E_TARGET=prod runs the same flows against a deployed Workspace instead of the local throw-away stack:
 *   E2E_TARGET=prod E2E_WEB=https://… E2E_API=https://…/api E2E_ADMIN_EMAIL=… E2E_ADMIN_PASSWORD=… npx playwright test
 * Nothing is started locally; tests that need short-lived tokens or direct database access are skipped.
 */
export const PROD = process.env.E2E_TARGET === 'prod';
export const E2E_API = PROD ? process.env.E2E_API! : `http://localhost:${API_PORT}/api`;
export const E2E_ADMIN = PROD
  ? { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! }
  : { email: 'admin@e2e.test', password: 'E2e-admin-pass-2026!' };

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: PROD ? process.env.E2E_WEB : `http://localhost:${WEB_PORT}`,
    channel: 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: PROD ? [] : [
    {
      command: `node "${path.join(__dirname, 'e2e/reset-db.mjs')}" && npm run serve`,
      cwd: path.join(__dirname, '../backend'),
      url: `http://localhost:${API_PORT}/api/health`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        AURIC_PORT: String(API_PORT),
        AURIC_DATABASE_URL: onE2eDb(backendEnv.AURIC_DATABASE_URL!),
        AURIC_APP_DATABASE_URL: onE2eDb(backendEnv.AURIC_APP_DATABASE_URL!),
        AURIC_SYSTEM_DATABASE_URL: onE2eDb(backendEnv.AURIC_SYSTEM_DATABASE_URL!),
        AURIC_CORS_ORIGINS: `http://localhost:${WEB_PORT}`,
        AURIC_APP_URL: `http://localhost:${WEB_PORT}`,
        AURIC_BOOTSTRAP_ADMIN_EMAIL: E2E_ADMIN.email,
        AURIC_BOOTSTRAP_ADMIN_PASSWORD: E2E_ADMIN.password,
        // Files go to Cloudflare R2 (the bucket and keys come from backend/.env) under their own e2e prefix.
        // E2E_STORAGE=local keeps them in a temp folder instead.
        ...(process.env.E2E_STORAGE === 'local'
          ? { AURIC_FILE_STORAGE_DRIVER: 'local', AURIC_FILE_STORAGE_PATH: fs.mkdtempSync(path.join(os.tmpdir(), 'auric-ws-e2e-')) }
          : { AURIC_FILE_STORAGE_DRIVER: 'r2', AURIC_R2_KEY_PREFIX: 'workspace-e2e' }),
        AURIC_SMTP_URL: '',
        AURIC_LOG_LEVEL: 'warn',
        // Short-lived access tokens, so session renewal (including across tabs) is exercised for real.
        AURIC_ACCESS_TOKEN_TTL: '20',
      },
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      cwd: __dirname,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { VITE_API_URL: `http://localhost:${API_PORT}/api`, VITE_DEV_ACCOUNTS: '[]' },
    },
  ],
});
