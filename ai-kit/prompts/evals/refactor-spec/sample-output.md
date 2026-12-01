Changes in `tests/legacy/cart.spec.ts`

- `page.locator('#add')` moved into `CartPage.addButton` as `getByRole('button', { name: 'Add to cart' })`.
- The fixed wait is gone; the total uses a web-first assertion: `await expect(cart.total).toHaveText('$9.99')`.

Before and after: the same 2 tests pass, with no assertion weakened.
