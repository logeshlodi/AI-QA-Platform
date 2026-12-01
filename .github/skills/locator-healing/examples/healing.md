# Example

Old: `page.locator('#checkout')` — the id was removed in the redesign.
New: `page.getByRole('button', { name: 'Go to checkout' }).describe('checkout button')`
Changed: `src/pages/saucedemo/cart.page.ts:14`. Ran `tests/journeys/checkout.spec.ts`: 3 passed.
