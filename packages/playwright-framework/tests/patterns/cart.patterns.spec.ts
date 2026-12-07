import { resolveTarget } from '@aiqa/shared';
import { SAUCE_PRODUCT_IDS, signedInWithCart } from '../../src/app-actions';
import { expect, test } from '../../src/fixtures';
import { Actor, AddToCart, BrowseTheWeb, CartCount, Login } from '../../src/screenplay';

// One task three ways: two products in the cart, and the cart says 2.
// docs/adr/0018-page-objects-app-actions-screenplay.md compares them and says which this repo uses where.

test.describe('Three patterns, one task', { tag: ['@lab', '@regression', '@team-storefront'] }, () => {
  test.use({ targetName: 'saucedemo' });

  test('page objects: the screens a user sees, as classes', async ({ loginFlow, inventoryPage }) => {
    await loginFlow.loginAs('standard');
    await inventoryPage.addToCart('Sauce Labs Backpack');
    await inventoryPage.addToCart('Sauce Labs Bike Light');
    await expect(inventoryPage.header.cartBadge).toHaveText('2');
  });

  test('app actions: the state set directly, the screen only checked', async ({ context, page }) => {
    await signedInWithCart(context, resolveTarget('saucedemo').baseUrl, {
      cart: [SAUCE_PRODUCT_IDS.backpack, SAUCE_PRODUCT_IDS.bikeLight],
    });
    await page.goto('/inventory.html');
    await expect(page.getByTestId('shopping-cart-badge')).toHaveText('2');
  });

  test('screenplay: an actor with abilities performs tasks and asks questions', async ({ page }) => {
    const shopper = Actor.named('Logesh').whoCan(BrowseTheWeb.using(page));
    await shopper.attemptsTo(
      Login.as('standard_user'),
      AddToCart.product('Sauce Labs Backpack'),
      AddToCart.product('Sauce Labs Bike Light'),
    );
    await expect.poll(() => shopper.asks(CartCount)).toBe('2');
  });
});
