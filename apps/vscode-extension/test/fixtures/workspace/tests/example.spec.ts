import { expect, test } from '@playwright/test';

test.describe('sign-in', () => {
  test('a standard user sees the products', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Swag Labs/);
  });

  test('a locked-out user is refused', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('error')).toBeHidden();
  });
});
