/**
 * App actions: put the application in the state a test needs through the application's own state,
 * not through its screens. SauceDemo keeps the signed-in user in a cookie and the cart in
 * localStorage, so a test that is about the cart can start with a full cart in one step.
 * (docs/adr/0018-page-objects-app-actions-screenplay.md)
 */
import type { BrowserContext } from '@playwright/test';

/** SauceDemo's product ids, as its cart stores them. */
export const SAUCE_PRODUCT_IDS = {
  backpack: 4,
  bikeLight: 0,
  boltTShirt: 1,
  fleeceJacket: 5,
  onesie: 2,
  redTShirt: 3,
} as const;

export async function signedInWithCart(
  context: BrowserContext,
  baseUrl: string,
  { user = 'standard_user', cart = [] as number[] } = {},
): Promise<void> {
  await context.addCookies([{ name: 'session-username', value: user, url: baseUrl }]);
  await context.addInitScript(
    (ids) => window.localStorage.setItem('cart-contents', JSON.stringify(ids)),
    cart,
  );
}
