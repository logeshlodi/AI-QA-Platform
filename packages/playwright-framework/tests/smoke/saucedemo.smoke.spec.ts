// The smoke gate for every browser and device project: a standard user signs in and sees the
// products, and a locked-out user is told why.
import { expect, test } from '../../src/fixtures';
import { requirement } from '@aiqa/shared';

test.use({ targetName: 'saucedemo' });

// The gate for every browser and device project: is the app usable at all?
test.describe(
  'SauceDemo smoke',
  { tag: ['@smoke', '@critical', '@team-storefront'], annotation: requirement('SHOP-1', 'SHOP-2') },
  () => {
    test('a standard user logs in and sees six products', async ({ loginFlow, inventoryPage }) => {
      await loginFlow.loginAs('standard');
      await expect(inventoryPage.title).toHaveText('Products');
      await expect(inventoryPage.cards).toHaveCount(6);
    });

    test('a locked-out user is told why', async ({ loginFlow, loginPage }) => {
      await loginFlow.loginAs('lockedOut');
      await expect(loginPage.error).toContainText('Sorry, this user has been locked out.');
    });
  },
);
