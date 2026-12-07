import { requirement } from '@aiqa/shared';
import { InventoryPage } from '../../src/pages/saucedemo/inventory.page';
import { expect, test } from '../../src/fixtures';

// The role fixture: each test starts signed in as its role, from a session saved once per worker.

test.describe(
  'Signed in by role',
  { tag: ['@journey', '@regression', '@team-storefront'], annotation: requirement('SHOP-1') },
  () => {
    test.use({ targetName: 'saucedemo' }); // skipped, not failed, when SauceDemo is down

    test('the standard user starts on the products page', async ({ signedInPage }) => {
      const inventory = new InventoryPage(signedInPage);
      await expect(inventory.title).toHaveText('Products');
    });

    test.describe('as the problem user', () => {
      test.use({ role: 'problem' });
      test('every product shows the same image (the bug this account demonstrates)', async ({
        signedInPage,
      }) => {
        const products = signedInPage.getByTestId('inventory-item').getByRole('img');
        await expect(products).toHaveCount(6); // all six rendered before their sources are read
        const sources = await products.evaluateAll((imgs) => imgs.map((img) => img.getAttribute('src')));
        expect(new Set(sources).size).toBe(1);
      });
    });
  },
);
