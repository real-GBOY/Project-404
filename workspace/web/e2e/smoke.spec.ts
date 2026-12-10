import { expect, test } from '@playwright/test';
import { E2E_ADMIN } from '../playwright.config';
import { signIn } from './helpers';

test('the admin signs in to an empty workspace', async ({ page }) => {
  await signIn(page, E2E_ADMIN.email, E2E_ADMIN.password);
  await expect(page.getByRole('heading', { name: /Overview/ })).toBeVisible();
  await expect(page.getByText('Test accounts')).toHaveCount(0);
});
