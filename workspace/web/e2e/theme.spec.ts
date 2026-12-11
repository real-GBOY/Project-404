import { expect, test } from '@playwright/test';
import { E2E_ADMIN } from '../playwright.config';
import { signIn } from './helpers';

const theme = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.dataset.theme);
const colours = (page: import('@playwright/test').Page) =>
  page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, text: getComputedStyle(document.body).color }));

test('the theme follows the device until chosen, switches both ways, and is remembered', async ({ browser }) => {
  // A device in dark mode starts dark.
  const dark = await browser.newContext({ colorScheme: 'dark' });
  const page = await dark.newPage();
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  expect(await theme(page)).toBe('dark');
  expect(await colours(page)).toEqual({ bg: 'rgb(10, 10, 11)', text: 'rgb(244, 241, 232)' });

  // Switch to light: paper background, dark text, and it survives a reload.
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  expect(await theme(page)).toBe('light');
  expect(await colours(page)).toEqual({ bg: 'rgb(246, 244, 238)', text: 'rgb(20, 20, 20)' });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Switch to dark mode' })).toBeVisible();
  expect(await theme(page)).toBe('light');

  // And back.
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  expect(await theme(page)).toBe('dark');
  await dark.close();

  // A device in light mode starts light, before anyone chooses (also on the sign-in page).
  const light = await browser.newContext({ colorScheme: 'light' });
  const p2 = await light.newPage();
  await p2.goto('/');
  expect(await theme(p2)).toBe('light');
  await expect(p2.getByRole('button', { name: 'Switch to dark mode' })).toBeVisible();
  await light.close();
});
