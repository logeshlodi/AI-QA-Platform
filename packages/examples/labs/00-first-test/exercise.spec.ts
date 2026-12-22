import { expect, test } from '@playwright/test';

// Lab 00: your first test. It opens SauceDemo and stops there. Follow
// docs/learning/first-test-in-15-minutes.md to finish it: sign in, then check what the user sees.
// Until you do, it fails on purpose: the expected title below is a placeholder.

test('a standard user signs in and sees the products', async ({ page }) => {
  await page.goto('https://www.saucedemo.com/');

  // Step 4 of the guide: fill the username and password, then click Login.

  // Step 5: check the page that opens. Replace 'TODO' with the title the user should see.
  await expect(page.getByTestId('title')).toHaveText('TODO', { timeout: 5_000 });
});
