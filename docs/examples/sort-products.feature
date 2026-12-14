# An example story for `pnpm aiqa orchestrate` (Phase 11, Sprint A3). The SauceDemo products page
# already has a spec that checks the first scenario: run it with
#   pnpm aiqa orchestrate --story docs/examples/sort-products.feature \
#     --specs packages/playwright-framework/tests/journeys/checkout.spec.ts
Feature: Sort products by price

  As a shopper
  I want to sort the products by price
  So that I find the cheapest item quickly

  Scenario: Sort by price, low to high
    Given I am logged in on the products page
    When I sort the products by price, low to high
    Then the prices are shown from lowest to highest
    And all 6 products are still shown

  Scenario: Sort by price, high to low
    Given I am logged in on the products page
    When I sort the products by price, high to low
    Then the prices are shown from highest to lowest
