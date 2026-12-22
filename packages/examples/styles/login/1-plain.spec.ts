import { expect, test } from '@playwright/test';

// Style 1, plain: every step written out in the test. The quickest to start and the easiest to read
// for one test; with a hundred tests, every locator is repeated a hundred times. The password is
// SauceDemo's own, printed on its login page.

test.describe('Login, plain', { tag: ['@lab', '@team-storefront'] }, () => {
  test('a standard user signs in and sees the products', async ({ page }) => {
    await page.goto('https://www.saucedemo.com/');
    await page.getByPlaceholder('Username').fill('standard_user');
    await page.getByPlaceholder('Password').fill('secret_sauce');
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page.getByTestId('title')).toHaveText('Products');
  });

  test('a locked-out user is told why', async ({ page }) => {
    await page.goto('https://www.saucedemo.com/');
    await page.getByPlaceholder('Username').fill('locked_out_user');
    await page.getByPlaceholder('Password').fill('secret_sauce');
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page.getByTestId('error')).toContainText('Sorry, this user has been locked out.');
  });
});
