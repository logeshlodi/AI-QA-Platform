import { expect, test } from '@playwright/test';

// Lab 00, finished: the first test from docs/learning/first-test-in-15-minutes.md. It signs in to
// SauceDemo, a public practice shop, and checks what a user sees. The password is SauceDemo's own,
// printed on its login page for everyone.

test('a standard user signs in and sees the products', async ({ page }) => {
  await page.goto('https://www.saucedemo.com/');

  await page.getByPlaceholder('Username').fill('standard_user');
  await page.getByPlaceholder('Password').fill('secret_sauce');
  await page.getByRole('button', { name: 'Login' }).click();

  await expect(page).toHaveURL(/inventory\.html/);
  await expect(page.getByTestId('title')).toHaveText('Products');
});
