import { expect, type Locator, type Page } from '@playwright/test';

/** Sign in through the real sign-in form. Leaves the page on the signed-in home. */
export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

/** Go to a hash route, e.g. '#/projects'. */
export async function go(page: Page, hash: string) {
  await page.evaluate((h) => (window.location.hash = h), hash);
  await page.waitForTimeout(400);
}

/** Pick an option in the AURIC dropdown (a combobox button + listbox). */
export async function pick(scope: Page | Locator, combo: string, option: string | RegExp) {
  const page = 'page' in scope ? scope.page() : scope;
  await scope.getByRole('combobox', { name: combo, exact: true }).click();
  await page.getByRole('option', { name: option }).first().click();
}

/** The open sheet / dialog. */
export const sheet = (page: Page) => page.getByRole('dialog').last();
