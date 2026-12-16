// The labelled test cases for "test case to automation" (Phase 11, Sprint A4): 20 manual test cases, in
// every format the reader takes, against the demo sites the plan names (SauceDemo, the Playwright
// TodoMVC demo and the Restful-Booker API). Each is labelled with what a QA engineer would say it
// holds: the site it tests, how many steps and how many expected results. CI checks that the reader
// and the mapper agree with every label (tests/automate-eval.test.ts); the laptop's nightly runs the
// whole pipeline on them (`aiqa agents eval automate`), and its gate is the roadmap's: 15 of the 20
// reach an approvable spec with no hand edits.
//
// No case holds a password: the sign-in steps name the demo user, and the specs take its password
// from the framework's users module, as every other spec does.

/** The demo sites the cases test, by their name in @aiqa/shared's targets. */
export type AutomateEvalTarget = 'saucedemo' | 'todomvc' | 'restfulBooker';

export interface AutomateEvalCase {
  /** The case's id after reading: the tool's own id, or, for Gherkin, one made from the scenario's title. */
  id: string;
  /** The file name it would have, whose extension tells the reader its format. */
  source: string;
  /** The test case as a tester would paste it. */
  text: string;
  /** What a QA engineer would label it with. */
  label: { target: AutomateEvalTarget; steps: number; expected: number; kind: 'ui' | 'api' };
}

const SAUCEDEMO = 'https://www.saucedemo.com/';
const TODOMVC = 'https://demo.playwright.dev/todomvc/';
const BOOKER = 'https://restful-booker.herokuapp.com';

/** An Xray JSON export of one test, as Xray Cloud writes it. */
const xray = (key: string, summary: string, steps: [string, string, string][]): string =>
  JSON.stringify(
    {
      key,
      summary,
      labels: ['automate-eval'],
      steps: steps.map(([action, data, result]) => ({ action, data, result })),
    },
    null,
    2,
  );

export const AUTOMATE_EVAL_CASES: AutomateEvalCase[] = [
  // SauceDemo: ten cases, from sign-in to a finished order.
  {
    id: 'SD-E01',
    source: 'sd-e01.txt',
    text: `Title: A standard user signs in and sees the products
ID: SD-E01
Page: ${SAUCEDEMO}

Steps:
1. Sign in as standard_user
   Expected: the products page opens with the title Products
2. Look at the product list
   Expected: six products are listed`,
    label: { target: 'saucedemo', steps: 2, expected: 2, kind: 'ui' },
  },
  {
    id: 'SD-E02',
    source: 'sd-e02.txt',
    text: `Title: A locked-out user is refused with a reason
ID: SD-E02
Page: ${SAUCEDEMO}

Steps:
1. Sign in as locked_out_user -> the error says "Epic sadface: Sorry, this user has been locked out."
2. Look at the address bar -> the login page is still shown`,
    label: { target: 'saucedemo', steps: 2, expected: 2, kind: 'ui' },
  },
  {
    id: 'SD-E03',
    source: 'sd-e03.txt',
    text: `Title: Signing in with no user name asks for one
ID: SD-E03
Page: ${SAUCEDEMO}

Steps:
1. Leave the user name and password empty
2. Click Login -> the error says "Epic sadface: Username is required"`,
    label: { target: 'saucedemo', steps: 2, expected: 1, kind: 'ui' },
  },
  {
    id: 'sorting-by-price-shows-the-cheapest-product-first',
    source: 'sd-e04.feature',
    text: `@automate-eval
Feature: Sorting products

  Scenario: Sorting by price shows the cheapest product first
    Given I am signed in to ${SAUCEDEMO} as standard_user
    When I sort the products by "Price (low to high)"
    Then the first product is "Sauce Labs Onesie" at $7.99
    And the last product is "Sauce Labs Fleece Jacket" at $49.99`,
    label: { target: 'saucedemo', steps: 1, expected: 2, kind: 'ui' },
  },
  {
    id: 'sorting-by-name-from-z-to-a',
    source: 'sd-e05.feature',
    text: `Feature: Sorting products

  Scenario: Sorting by name from Z to A
    Given I am signed in to ${SAUCEDEMO} as standard_user
    When I sort the products by "Name (Z to A)"
    Then the first product is "Test.allTheThings() T-Shirt (Red)"`,
    label: { target: 'saucedemo', steps: 1, expected: 1, kind: 'ui' },
  },
  {
    id: 'SD-E06',
    source: 'sd-e06.txt',
    text: `Title: Removing the only item empties the cart badge
ID: SD-E06
Page: ${SAUCEDEMO}

Preconditions:
- Signed in as standard_user

Steps:
1. Click "Add to cart" on Sauce Labs Bike Light -> the cart badge shows 1
2. Click "Remove" on Sauce Labs Bike Light -> the cart badge is gone`,
    label: { target: 'saucedemo', steps: 2, expected: 2, kind: 'ui' },
  },
  {
    id: 'C201',
    source: 'sd-e07.csv',
    text: `ID,Title,Section,Preconditions,Steps (Step),Steps (Expected Result)
C201,Two items in the cart are both listed,Cart,"Signed in to ${SAUCEDEMO} as standard_user",Click Add to cart on Sauce Labs Backpack,The cart badge shows 1
,,,,Click Add to cart on Sauce Labs Bolt T-Shirt,The cart badge shows 2
,,,,Open the cart,Sauce Labs Backpack and Sauce Labs Bolt T-Shirt are listed`,
    label: { target: 'saucedemo', steps: 3, expected: 3, kind: 'ui' },
  },
  {
    id: 'C202',
    source: 'sd-e08.csv',
    text: `ID,Title,Section,Preconditions,Steps (Step),Steps (Expected Result)
C202,Checkout asks for a first name,Checkout,"Signed in to ${SAUCEDEMO} as standard_user with Sauce Labs Backpack in the cart",Open the cart and click Checkout,The form asks for a first name a last name and a postal code
,,,,Click Continue with every field empty,The error says Error: First Name is required`,
    label: { target: 'saucedemo', steps: 2, expected: 2, kind: 'ui' },
  },
  {
    id: 'SD-E09',
    source: 'sd-e09.json',
    text: xray('SD-E09', `Checkout totals add the tax (${SAUCEDEMO})`, [
      ['Sign in as standard_user and add Sauce Labs Backpack to the cart', '', 'The cart badge shows 1'],
      ['Open the cart and click Checkout', '', 'The checkout form is shown'],
      [
        'Fill in the form and click Continue',
        'First name Ada, last name Lovelace, postal code 10115',
        'The overview shows Item total: $29.99',
      ],
      ['Read the totals', '', 'Tax: $2.40 and Total: $32.39'],
    ]),
    label: { target: 'saucedemo', steps: 4, expected: 4, kind: 'ui' },
  },
  {
    id: 'SD-E10',
    source: 'sd-e10.json',
    text: xray('SD-E10', `A finished order thanks the shopper (${SAUCEDEMO})`, [
      ['Sign in as standard_user and add Sauce Labs Onesie to the cart', '', ''],
      [
        'Check out',
        'First name Ada, last name Lovelace, postal code 10115',
        'The overview lists Sauce Labs Onesie',
      ],
      ['Click Finish', '', 'The page says Thank you for your order!'],
    ]),
    label: { target: 'saucedemo', steps: 3, expected: 2, kind: 'ui' },
  },

  // The Playwright TodoMVC demo: seven cases.
  {
    id: 'TODO-E01',
    source: 'todo-e01.txt',
    text: `Title: A new todo is listed with one item left
ID: TODO-E01
Page: ${TODOMVC}

Steps:
1. Type "Buy milk" in "What needs to be done?" and press Enter
   Expected: Buy milk is listed
   Expected: the counter says 1 item left`,
    label: { target: 'todomvc', steps: 1, expected: 2, kind: 'ui' },
  },
  {
    id: 'TODO-E02',
    source: 'todo-e02.txt',
    text: `Title: Completing a todo lowers the count
ID: TODO-E02
Page: ${TODOMVC}

Steps:
1. Add the todos "Buy milk" and "Walk the dog" -> the counter says 2 items left
2. Tick the box beside Buy milk -> the counter says 1 item left`,
    label: { target: 'todomvc', steps: 2, expected: 2, kind: 'ui' },
  },
  {
    id: 'the-active-filter-hides-completed-todos',
    source: 'todo-e03.feature',
    text: `Feature: Filtering todos

  Scenario: The Active filter hides completed todos
    Given I open ${TODOMVC} with the todos "Buy milk" and "Walk the dog"
    And I have ticked "Buy milk"
    When I click the "Active" filter
    Then only "Walk the dog" is listed`,
    label: { target: 'todomvc', steps: 1, expected: 1, kind: 'ui' },
  },
  {
    id: 'the-completed-filter-shows-only-completed-todos',
    source: 'todo-e04.feature',
    text: `Feature: Filtering todos

  Scenario: The Completed filter shows only completed todos
    Given I open ${TODOMVC} with the todos "Buy milk" and "Walk the dog"
    And I have ticked "Walk the dog"
    When I click the "Completed" filter
    Then only "Walk the dog" is listed`,
    label: { target: 'todomvc', steps: 1, expected: 1, kind: 'ui' },
  },
  {
    id: 'C301',
    source: 'todo-e05.csv',
    text: `ID,Title,Section,Preconditions,Steps (Step),Steps (Expected Result)
C301,Clear completed removes finished todos,Todos,"Open ${TODOMVC}",Add the todos Buy milk and Walk the dog,Both todos are listed
,,,,Tick the box beside Buy milk,
,,,,Click Clear completed,Only Walk the dog is listed`,
    label: { target: 'todomvc', steps: 3, expected: 2, kind: 'ui' },
  },
  {
    id: 'TODO-E06',
    source: 'todo-e06.json',
    text: xray('TODO-E06', `Editing a todo renames it (${TODOMVC})`, [
      ['Add the todo "Buy milk"', '', 'Buy milk is listed'],
      [
        'Double-click Buy milk, change it to "Buy oat milk" and press Enter',
        '',
        'Buy oat milk is listed and Buy milk is not',
      ],
    ]),
    label: { target: 'todomvc', steps: 2, expected: 2, kind: 'ui' },
  },
  {
    id: 'TODO-E07',
    source: 'todo-e07.txt',
    text: `Title: Ticking every todo with the toggle-all box empties the count
ID: TODO-E07
Page: ${TODOMVC}

Steps:
1. Add the todos "Buy milk" and "Walk the dog"
2. Click "Mark all as complete" -> the counter says 0 items left`,
    label: { target: 'todomvc', steps: 2, expected: 1, kind: 'ui' },
  },

  // Restful-Booker: three API cases, one call or two each (never in a loop: it is a shared demo).
  {
    id: 'RB-E01',
    source: 'rb-e01.txt',
    text: `Title: The booking API answers its health check
ID: RB-E01
Page: ${BOOKER}/ping

Steps:
1. Send GET /ping -> the status is 201 Created`,
    label: { target: 'restfulBooker', steps: 1, expected: 1, kind: 'api' },
  },
  {
    id: 'C401',
    source: 'rb-e02.csv',
    text: `ID,Title,Section,Preconditions,Steps (Step),Steps (Expected Result)
C401,A new booking reads back with its guest name,Bookings,"The API at ${BOOKER}",Send POST /booking with a guest name dates and a price,The status is 200 and the answer has a bookingid
,,,,Send GET /booking/{bookingid},The status is 200 and the firstname is the one sent`,
    label: { target: 'restfulBooker', steps: 2, expected: 2, kind: 'api' },
  },
  {
    id: 'an-unknown-booking-id-is-not-found',
    source: 'rb-e03.feature',
    text: `Feature: Reading bookings

  Scenario: An unknown booking id is not found
    Given the booking API at ${BOOKER}
    When I send GET /booking/999999999
    Then the status is 404`,
    label: { target: 'restfulBooker', steps: 1, expected: 1, kind: 'api' },
  },
];
