Closest: `tests/features/sorting.spec.ts`, test "a shopper sorts products by price, low to high".

Reuse: the `inventoryPage` fixture, `inventoryPage.sortSelect` and the price list read; only the option
("Price (high to low)") and the expected order change. Page object: `src/pages/saucedemo/inventory.page.ts`.
Put the new test in the same file.
