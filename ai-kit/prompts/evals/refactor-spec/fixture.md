Spec tests/legacy/cart.spec.ts: page.locator('#add').click(); await page.waitForTimeout(1000);
expect(await page.locator('.total').textContent()).toBe('$9.99'); (2 tests pass before the refactor)
