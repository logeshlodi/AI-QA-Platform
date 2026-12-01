# Example: review of a changed cart spec

Diff (added lines only):

```ts
+  await page.waitForTimeout(2000);
+  await page.locator('//button[text()="Checkout"]').click();
+  test('test 3', async ({ page }) => {
```

Findings:

| File:line                      | Severity | Rule                      | Consequence                                 | Fix                                                                    |
| ------------------------------ | -------- | ------------------------- | ------------------------------------------- | ---------------------------------------------------------------------- |
| tests/features/cart.spec.ts:18 | must     | no-fixed-wait             | slow when the page is fast, flaky when slow | `await page.waitForResponse('**/cart')`                                |
| tests/features/cart.spec.ts:19 | must     | no-xpath                  | breaks on any layout change                 | `cart.checkoutButton` with `getByRole('button', { name: 'Checkout' })` |
| tests/features/cart.spec.ts:21 | should   | title-says-what-user-gets | the report says nothing about the behaviour | "a shopper with two items sees the total of both"                      |
