Read 1 test case(s). Check each one below before anything is generated from it.

---

# Add a backpack to the cart

Id: SD-101. Read from add-to-cart.md as manual steps.
Page: https://www.saucedemo.com/
Tags: @smoke

## Before the test

- Signed in as standard_user

## Steps

1. Open the products page
2. Click "Add to cart" on Sauce Labs Backpack
   - Expect: the cart badge shows 1
3. Open the cart
   - Expect: Sauce Labs Backpack is listed with the price $29.99
4. Click Checkout

## Expected at the end

- The checkout form asks for a first name, a last name and a postal code

4 step(s) and 3 expected result(s), each to become at least one assertion.
