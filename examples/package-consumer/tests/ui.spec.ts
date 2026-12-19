import { expect, test } from '@logeshlodi/playwright-framework';

// The framework's fixtures, page objects and flows, as another team gets them from the registry.
test('a shopper signs in and puts a product in the cart', async ({ loginFlow, inventoryPage }) => {
  await loginFlow.loginAs('standard');
  await inventoryPage.addToCart('Sauce Labs Backpack');
  await expect(inventoryPage.header.cartBadge).toHaveText('1');
});
