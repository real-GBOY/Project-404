import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test.describe.configure({ mode: 'serial' });

/** Local dev test account (from the git-ignored .env.local), used only against the local API. */
function localAdmin(): { email: string; password: string } {
  const env = fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8');
  const raw = env.match(/^VITE_DEV_ACCOUNTS=(.*)$/m)![1]!.trim().replace(/^'|'$/g, '');
  const list = JSON.parse(raw) as { email: string; password: string }[];
  return list.find((a) => a.email.startsWith('admin@'))!;
}

const swReady = (page: Page) =>
  page.evaluate(async () => {
    const sw = (await navigator.serviceWorker.ready).active!;
    if (sw.state !== 'activated') await new Promise<void>((r) => sw.addEventListener('statechange', () => sw.state === 'activated' && r()));
    return sw.state;
  });
const cachedUrls = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url);
    return out;
  });

test('Chrome sees it as installable: manifest, icons and a controlling service worker', async ({ page, request }) => {
  const m = await (await request.get('/manifest.webmanifest')).json();
  expect(m).toMatchObject({ name: 'AURIC Workspace', short_name: 'AURIC', start_url: '/', scope: '/', display: 'standalone' });
  for (const icon of m.icons as { src: string; sizes: string; purpose: string }[]) {
    const res = await request.get(icon.src);
    expect(res.status(), icon.src).toBe(200);
    const png = await res.body();
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    expect(`${w}x${h}`, icon.src).toBe(icon.sizes);
  }
  expect(m.icons.some((i: { purpose: string; sizes: string }) => i.purpose === 'maskable' && i.sizes === '512x512')).toBe(true);

  await page.goto('/');
  expect(await swReady(page)).toBe('activated');
  await page.reload();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // Chrome's own installability check.
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Test browsers run like private windows, where Chrome never offers installs ("in-incognito"); anything else
  // would be a real problem with the manifest, icons or service worker.
  expect(installabilityErrors.filter((e: { errorId: string }) => e.errorId !== 'in-incognito')).toEqual([]);

  // The app shell is saved for offline use.
  const urls = await cachedUrls(page);
  expect(urls.some((u) => u.endsWith('/index.html'))).toBe(true);
  expect(urls.some((u) => /\/assets\/index-.*\.js$/.test(u))).toBe(true);
});

test('offline: the app still opens, and says it is offline', async ({ page, context }) => {
  await page.goto('/');
  await swReady(page);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText('You are offline.')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('You are offline.')).toHaveCount(0);
});

test('private data is never cached: no API response ends up in the caches after signing in', async ({ page }) => {
  const admin = localAdmin();
  await page.goto('/');
  await swReady(page);
  await page.getByLabel('Email').fill(admin.email);
  await page.getByLabel('Password').fill(admin.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' }).first()).toBeVisible();
  await page.evaluate(() => (window.location.hash = '#/projects'));
  await page.waitForTimeout(1500);
  const urls = await cachedUrls(page);
  expect(urls.length).toBeGreaterThan(5);
  expect(urls.filter((u) => u.includes('/api/'))).toEqual([]);
  // The installed app offers itself on Profile.
  await page.evaluate(() => (window.location.hash = '#/profile'));
  await expect(page.getByRole('heading', { name: 'App' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Password' })).toBeVisible();
});

test('a new version is offered with Reload, and takes over when chosen', async ({ page }) => {
  await page.goto('/');
  await swReady(page);
  await page.reload();
  const before = await page.evaluate(async () => (await caches.keys()).find((k) => k.startsWith('auric-shell-')));
  // Publish a "new version": change the service worker on the server (same as a new deploy).
  const sw = path.join(process.cwd(), 'dist', 'sw.js');
  const original = fs.readFileSync(sw, 'utf8');
  fs.writeFileSync(sw, original.replace(/const VERSION = '([^']+)'/, "const VERSION = '$1-next'"));
  try {
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    await expect(page.getByText('A new version of the Workspace is ready.')).toBeVisible();
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Reload' }).click()]);
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).find((k) => k.startsWith('auric-shell-')))).toMatch(/-next$/);
    expect(before).not.toMatch(/-next$/);
    await expect(page.getByText('A new version of the Workspace is ready.')).toHaveCount(0);
  } finally {
    fs.writeFileSync(sw, original);
  }
});
