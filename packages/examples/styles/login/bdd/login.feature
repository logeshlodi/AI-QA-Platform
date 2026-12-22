# Style 3, BDD: the behaviour in Gherkin, in words a product owner can read and agree. playwright-bdd
# turns each scenario into a Playwright test (pnpm test:labs runs bddgen first); the steps that do the
# work are in login.steps.ts.
@lab @team-storefront
Feature: Login, BDD

  Scenario: A standard user signs in and sees the products
    Given I am on the login page
    When I sign in as "standard_user"
    Then I see the page "Products"

  Scenario: A locked-out user is told why
    Given I am on the login page
    When I sign in as "locked_out_user"
    Then I am told "Sorry, this user has been locked out."
