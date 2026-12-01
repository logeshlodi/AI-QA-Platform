# Example

- `src/pages/shop/cart.page.ts:22` should — `btn1` breaks "naming-intent": the spec reads `cart.btn1.click()`, which says nothing. Rename to `checkoutButton`.
- `src/data/users.ts:5` should — `usr` breaks "naming-abbreviation". Rename to `standardUser`, matching `lockedOutUser` in the same file.
