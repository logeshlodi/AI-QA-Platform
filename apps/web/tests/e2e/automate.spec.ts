import { expect, test } from '@playwright/test';

// The paste box (Phase 11, Sprint A4), signed in as the viewer. It only reads, so nothing needs
// cleaning up and the tests run in any order.

const TAGS = { tag: ['@regression', '@team-platform'] };

const CASE = [
  'Title: Add a backpack to the cart',
  'ID: SD-101',
  'Page: https://www.saucedemo.com/',
  'Steps:',
  '1. Open the products page',
  '2. Click "Add to cart" on Sauce Labs Backpack -> the cart badge shows 1',
  '3. Open the cart',
].join('\n');

test(
  'a pasted test case is read back step by step, with the command to automate it',
  TAGS,
  async ({ page }) => {
    await page.goto('/automate');
    await page.getByLabel('Test case', { exact: true }).fill(CASE);
    await page.getByRole('button', { name: 'Read it back' }).click();

    const read = page.getByRole('article', { name: 'Add a backpack to the cart' });
    await expect(read).toContainText('SD-101');
    const steps = read.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(1)).toContainText('Expect: the cart badge shows 1');
    await expect(page.getByRole('link', { name: 'Save the paste as SD-101.txt' })).toHaveAttribute(
      'download',
      'SD-101.txt',
    );
    await expect(
      page.getByText('pnpm aiqa automate .aiqa/testcases/SD-101.txt --generate --run', { exact: true }),
    ).toBeVisible();
  },
);

test('a paste with no steps gets a sentence saying what to add', TAGS, async ({ page }) => {
  await page.goto('/automate');
  await page.getByLabel('Test case', { exact: true }).fill('Just a sentence about a login page.');
  await page.getByRole('button', { name: 'Read it back' }).click();
  // Next.js keeps its own empty route announcer with role alert outside main, so look inside main.
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Number the steps');
});
