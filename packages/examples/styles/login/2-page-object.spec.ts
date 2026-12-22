import { expect, test } from '@playwright/test';
import { LoginPage } from './login.page';

// Style 2, page object: the test says what the user does; LoginPage knows how. When the login form
// changes, login.page.ts changes and the tests do not.

test.describe('Login, page object', { tag: ['@lab', '@team-storefront'] }, () => {
  test('a standard user signs in and sees the products', async ({ page }) => {
    const login = new LoginPage(page);
    await login.open();
    await login.signInAs('standard_user');
    await expect(login.title).toHaveText('Products');
  });

  test('a locked-out user is told why', async ({ page }) => {
    const login = new LoginPage(page);
    await login.open();
    await login.signInAs('locked_out_user');
    await expect(login.error).toContainText('Sorry, this user has been locked out.');
  });
});
