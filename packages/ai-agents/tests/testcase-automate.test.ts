// From a read test case to a checked spec (Phase 11, Sprint A4): mapping onto this repository, the
// step-to-assertion map, the checks before any run, and the step writer.
import { describe, expect, it } from 'vitest';
import {
  assertionMap,
  automateOutputSchema,
  classApi,
  classMembers,
  composeSpec,
  dataTypes,
  endingClicks,
  fixtureClasses,
  formatAssertionMap,
  formatMapping,
  knownLocators,
  mapTestCase,
  MemoryRunLog,
  needsSetup,
  openingLines,
  pickTarget,
  preRunProblems,
  rankSimilar,
  readTestCases,
  repairMembers,
  type SiteApi,
  type StepAnswer,
  type StepWriterInput,
  stepTitle,
  type TargetRef,
  testCaseScenario,
  testIdAttributeOf,
  withoutRepeatedClicks,
  withPreRunChecks,
  writeTestCaseSpec,
} from '../src';
import { scriptedModel } from './mock';

const CASE = readTestCases(`Title: Add a backpack to the cart
ID: SD-101
Page: https://www.saucedemo.com/inventory.html

Preconditions:
- Signed in as standard_user

Steps:
1. Click "Add to cart" on Sauce Labs Backpack -> the cart badge shows 1
2. Open the cart
   Expected: Sauce Labs Backpack is listed

Expected result:
- The Checkout button is shown`)[0]!;

const TARGETS: TargetRef[] = [
  { name: 'saucedemo', baseUrl: 'https://www.saucedemo.com' },
  { name: 'todomvc', baseUrl: 'https://demo.playwright.dev/todomvc' },
  { name: 'apiMocking', baseUrl: 'https://demo.playwright.dev/api-mocking' },
];

const GOOD = `import { expect, test } from '../../../src/fixtures';

test.use({ targetName: 'saucedemo' });

test.describe('Cart', () => {
  test('a shopper sees the backpack in the cart', async ({ loginFlow, inventoryPage, cartPage }) => {
    await loginFlow.loginAs('standard');
    await test.step('1. Click Add to cart on Sauce Labs Backpack', async () => {
      await inventoryPage.addToCart('Sauce Labs Backpack');
      await expect(inventoryPage.cartBadge).toHaveText('1');
    });
    await test.step('2. Open the cart', async () => {
      await inventoryPage.openCart();
      await expect(cartPage.item('Sauce Labs Backpack')).toBeVisible();
      await expect(cartPage.checkoutButton).toBeVisible();
    });
  });
});
`;

describe('step titles and the scenario a test case becomes', () => {
  it('numbers each step and leaves out the quotes that would end the title', () => {
    expect(stepTitle({ n: 1, action: 'Click "Add to cart" on Sauce Labs Backpack' })).toBe(
      '1. Click Add to cart on Sauce Labs Backpack',
    );
  });

  it('checks the expected results for the whole case in the last step', () => {
    const scenario = testCaseScenario(CASE);
    expect(scenario.steps.map((s) => s.expected)).toEqual([
      ['the cart badge shows 1'],
      ['Sauce Labs Backpack is listed', 'The Checkout button is shown'],
    ]);
    expect(scenario.preconditions).toEqual(['Signed in as standard_user']);
  });
});

describe('the step-to-assertion map', () => {
  it('finds an assertion for every expected result in a good spec', () => {
    const map = assertionMap(CASE, GOOD);
    expect(map).toMatchObject({ expectedTotal: 3, expectedCovered: 3, complete: true });
    expect(map.steps[0]!.assertions).toEqual(["await expect(inventoryPage.cartBadge).toHaveText('1');"]);
    expect(formatAssertionMap(map)).toContain('Expected results with an assertion: 3 of 3.');
  });

  it('names a missing step and a step with too few assertions', () => {
    const code = GOOD.replace('      await expect(cartPage.checkoutButton).toBeVisible();\n', '').replace(
      "test.step('1.",
      "test.step('First",
    );
    const map = assertionMap(CASE, code);
    expect(map.complete).toBe(false);
    expect(map.steps.map((s) => [s.found, s.covered])).toEqual([
      [false, false],
      [true, false],
    ]);
    expect(map.expectedCovered).toBe(1);
    expect(formatAssertionMap(map)).toMatch(/missing step[\s\S]*not covered/);
  });

  it('does not count an assertion that is only in a comment', () => {
    const code = GOOD.replace(
      "      await expect(inventoryPage.cartBadge).toHaveText('1');",
      "      // await expect(inventoryPage.cartBadge).toHaveText('1');",
    );
    expect(assertionMap(CASE, code).steps[0]!.covered).toBe(false);
  });
});

describe('checks before any run', () => {
  const file = 'tests/generated/automate/sd-101.spec.ts';

  it('passes a spec that keeps the rules and checks every expected result', () => {
    expect(preRunProblems(file, GOOD, CASE, { targets: TARGETS, target: TARGETS[0] })).toEqual([]);
  });

  it('refuses a fixed wait, another site, an unknown target, an opt-out and a missing assertion', () => {
    const bad = GOOD.replace("targetName: 'saucedemo'", "targetName: 'shop'")
      .replace(
        '      await inventoryPage.openCart();',
        "      await page.waitForTimeout(500);\n      await page.goto('https://example.org/cart'); // review-ok: x",
      )
      .replace("      await expect(inventoryPage.cartBadge).toHaveText('1');\n", '');
    const problems = preRunProblems(file, bad, CASE, { targets: TARGETS, target: TARGETS[0] }).join('\n');
    expect(problems).toContain('review-ok');
    expect(problems).toContain('no-fixed-wait');
    expect(problems).toContain('https://example.org/cart is not one of the demo sites');
    expect(problems).toContain("targetName 'shop' is not a demo site");
    expect(problems).toContain("Add test.use({ targetName: 'saucedemo' })");
    expect(problems).toContain('Step 1 expects 1 result(s) but has 0 assertion(s)');
  });

  it('runs the next check only when the rules find nothing', async () => {
    const ran: number[] = [];
    const check = withPreRunChecks(file, CASE, { targets: TARGETS }, async (_code, attempt) => {
      ran.push(attempt);
      return { ok: true };
    });
    expect(await check(GOOD.replace('test.step', 'test.only'), 1)).toMatchObject({ ok: false });
    expect(await check(GOOD, 2)).toEqual({ ok: true });
    expect(ran).toEqual([2]);
  });
});

describe('mapping a test case onto the repository', () => {
  const FIXTURES = `import { CartPage } from '../pages/saucedemo/cart.page';
import { InventoryPage } from '../pages/saucedemo/inventory.page';
import { LoginFlow } from '../flows/login.flow';
export const test = base.extend<Fixtures>({
  inventoryPage: async ({ page }, use) => use(new InventoryPage(page)),
  cartPage: async ({ page }, use) => use(new CartPage(page)),
  loginFlow: async ({ loginPage }, use) => use(new LoginFlow(loginPage)),
  helper: async ({ page }, use) => use(new Unknown(page)),
});`;

  it('reads which class each fixture builds, and the members a spec may use', () => {
    expect(fixtureClasses(FIXTURES)).toEqual([
      {
        fixture: 'inventoryPage',
        className: 'InventoryPage',
        importPath: '../pages/saucedemo/inventory.page',
      },
      { fixture: 'cartPage', className: 'CartPage', importPath: '../pages/saucedemo/cart.page' },
      { fixture: 'loginFlow', className: 'LoginFlow', importPath: '../flows/login.flow' },
    ]);
    const members = classMembers(`export class InventoryPage extends BasePage {
  readonly title = this.page.getByText('Products');
  readonly cartBadge: Locator;
  private readonly secret = 1;
  constructor(page: Page) { super(page); }
  async addToCart(name: string): Promise<void> {
    if (name) {
      await this.page.click('x');
    }
  }
  private async helper() {}
}`);
    expect(members).toEqual(['title', 'cartBadge', 'addToCart']);
  });

  it('picks the site by the address the case names, the longest base first', () => {
    expect(pickTarget(CASE, TARGETS).target?.name).toBe('saucedemo');
    const todo = { ...CASE, url: 'https://demo.playwright.dev/todomvc/#/' };
    expect(pickTarget(todo, TARGETS).target?.name).toBe('todomvc');
    const other = { ...CASE, url: 'https://example.org/' };
    expect(pickTarget(other, TARGETS).target).toBeUndefined();
    expect(pickTarget(other, TARGETS).reason).toContain('not one of the demo sites');
  });

  it('picks the site by name when no address is given, and asks when two or none fit', () => {
    const named = { ...CASE, url: undefined, title: 'SauceDemo: add a backpack to the cart' };
    expect(pickTarget(named, TARGETS).target?.name).toBe('saucedemo');
    const none = { ...CASE, url: undefined };
    expect(pickTarget(none, TARGETS).reason).toContain('add the address');
  });

  it('ranks the specs that share the most words with the case', () => {
    const ranked = rankSimilar(CASE, [
      {
        path: 'tests/journeys/checkout.spec.ts',
        text: 'add backpack to cart, open the cart, checkout button',
      },
      { path: 'tests/smoke/login.spec.ts', text: 'sign in with a locked user' },
      { path: 'tests/visual/home.spec.ts', text: 'cart badge' },
    ]);
    expect(ranked.map((r) => r.path)).toEqual([
      'tests/journeys/checkout.spec.ts',
      'tests/visual/home.spec.ts',
    ]);
  });

  it("brings the site's page objects and the flows, and asks for a snapshot when a site has none", () => {
    const pageObjects = [
      ...fixtureClasses(FIXTURES).map((f) => ({
        ...f,
        members: ['x'],
        site: f.importPath.includes('/pages/saucedemo/') ? 'saucedemo' : undefined,
      })),
    ];
    const mapped = mapTestCase(CASE, { targets: TARGETS, pageObjects, specs: [] });
    expect(mapped.pageObjects.map((p) => p.fixture)).toEqual(['inventoryPage', 'cartPage', 'loginFlow']);
    expect(mapped.needsSnapshot).toBe(false);
    expect(formatMapping(mapped)).toContain('Target: saucedemo (https://www.saucedemo.com)');

    const todo = mapTestCase(
      { ...CASE, url: 'https://demo.playwright.dev/todomvc/' },
      {
        targets: TARGETS,
        pageObjects,
        specs: [],
      },
    );
    expect(todo).toMatchObject({ pageObjects: [], needsSnapshot: true });
    expect(formatMapping(todo)).toContain('No page objects cover this site yet');
  });
});

describe('what a spec may call on a site', () => {
  const PAGE = `export type SortOption = 'az' | 'za';

export class InventoryPage extends BasePage {
  protected readonly path = '/inventory.html';
  readonly header: HeaderComponent;
  readonly title: Locator;

  constructor(page: Page) {
    super(page);
    this.title = page.getByTestId('title').describe('Page title');
  }

  /** Find a card by its product name. */
  card(productName: string): ProductCard {
    return new ProductCard(this.cards);
  }

  async sortBy(option: SortOption): Promise<void> {
    await this.sort.selectOption(option);
  }
}`;

  it("lists a class's locators and methods with the words that describe them", () => {
    expect(classApi('inventoryPage (fixture)', PAGE).split('\n')).toEqual([
      "inventoryPage (fixture), at '/inventory.html':",
      '  goto(): Promise<void> // Open this page',
      '  header: HeaderComponent',
      '  title: Locator // Page title',
      '  card(productName: string): ProductCard // Find a card by its product name.',
      '  sortBy(option: SortOption): Promise<void>',
    ]);
  });

  it('gives the types a method takes, never a password', () => {
    const data = `export const SAUCE_PASSWORD = 'dev-only-x';
export const logins = {
  password: 'dev-only-x',
} as const;
export const sauceUsers = {
  standard: 'standard_user',
} as const;
export interface Customer {
  firstName: string;
}`;
    expect(dataTypes(PAGE)).toBe("type SortOption = 'az' | 'za';");
    expect(dataTypes(data)).toContain("standard: 'standard_user'");
    expect(dataTypes(data)).toContain('interface Customer');
    expect(dataTypes(data)).not.toMatch(/password/i);
  });

  it('moves a member to the only page object that has it, and leaves an unclear one alone', () => {
    const members = [
      'loginPage (fixture):',
      '  error: Locator',
      "inventoryPage (fixture), at '/inventory.html':",
      '  header: HeaderComponent',
      '  addToCart(productName: string): Promise<void>',
      'cartPage (fixture):',
      '  items: Locator',
      'checkoutPage (fixture):',
      '  error: Locator',
      'HeaderComponent:',
      '  cartBadge: Locator // Cart badge',
    ].join('\n');
    const repair = (code: string) => repairMembers(code, members);
    expect(repair("await inventoryPage.addToCart('A');")).toBe("await inventoryPage.addToCart('A');");
    expect(repair('expect(inventoryPage.items)')).toBe('expect(cartPage.items)');
    expect(repair('expect(cartPage.cartBadge)')).toBe('expect(inventoryPage.header.cartBadge)');
    expect(repair('expect(cartPage.error)')).toBe('expect(cartPage.error)');
    expect(repair('expect(cartPage.nothing)')).toBe('expect(cartPage.nothing)');
  });

  it('clicks a button that the model called like a function', () => {
    const members = [
      'inventoryPage (fixture):',
      '  card(productName: string): ProductCard',
      '  addToCart(productName: string): Promise<void>',
      'ProductCard:',
      '  addToCart: Locator',
    ].join('\n');
    const line = "await inventoryPage.card('Bike Light').addToCart();";
    expect(repairMembers(line, members)).toBe("await inventoryPage.card('Bike Light').addToCart.click();");
    const fine = "await inventoryPage.card('A').addToCart.click(); await inventoryPage.addToCart('A');";
    expect(repairMembers(fine, members)).toBe(fine);
  });

  it('drops a click that the method before it already made', () => {
    const page = [
      '  async fillCustomer(customer: Customer): Promise<void> {',
      '    await this.firstName.fill(customer.firstName);',
      '    await this.continueButton.click();',
      '  }',
      '',
      '  async sortBy(option: SortOption): Promise<void> {',
      '    await this.sort.selectOption(option);',
      '  }',
    ].join('\n');
    const clicks = endingClicks('checkoutPage', page);
    expect(clicks).toEqual({ 'checkoutPage.fillCustomer': 'checkoutPage.continueButton' });
    const fill = "await checkoutPage.fillCustomer({ firstName: 'Ada' });";
    const click = 'await checkoutPage.continueButton.click();';
    expect(withoutRepeatedClicks(`${fill}\n${click}`, clicks)).toBe(fill);
    // The same click after something else is meant.
    const fine = `${fill}\nawait checkoutPage.goto();\n${click}\n${click}`;
    expect(withoutRepeatedClicks(fine, clicks)).toBe(fine);
  });

  it('takes locators and the test id attribute only from specs of that site', () => {
    const specs = [
      { path: 'a', text: "test.use({ targetName: 'todomvc' });\npage.getByTestId('todo-item').nth(2);" },
      {
        path: 'two-sites',
        text: "({ targetName: 'saucedemo' }) ({ targetName: 'todomvc', testIdAttribute: 'data-testid' }) page.getByText('Products')",
      },
    ];
    expect(knownLocators(specs, 'todomvc')).toEqual(["page.getByTestId('todo-item')"]);
    expect(testIdAttributeOf(specs, 'todomvc')).toBe('data-testid');
    expect(testIdAttributeOf(specs, 'saucedemo')).toBeUndefined();
  });
});

describe('the step writer', () => {
  const file = 'tests/generated/automate/sd-101.spec.ts';
  const site: SiteApi = {
    members: 'inventoryPage (fixture):\n  addToCart(productName: string): Promise<void>',
    locators: [],
    fixtures: ['loginFlow', 'inventoryPage', 'cartPage'],
    users: { standard_user: 'standard', locked_out_user: 'lockedOut' },
    clicks: { 'checkoutPage.fillCustomer': 'checkoutPage.continueButton' },
  };
  const input: StepWriterInput = { testCase: CASE, target: TARGETS[0]!, site, file };
  const ANSWER: StepAnswer = {
    steps: {
      step1: {
        actionCode: "await inventoryPage.addToCart('Sauce Labs Backpack');",
        checkCode: ["await expect(inventoryPage.header.cartBadge).toHaveText('1');"],
      },
      step2: {
        actionCode: 'await inventoryPage.header.openCart();',
        checkCode: [
          "await expect(cartPage.itemNames).toHaveText('Sauce Labs Backpack');",
          'await expect(cartPage.checkoutButton).toBeVisible();',
        ],
      },
    },
  };
  /** The good answer with one step's fields replaced. */
  const answerWith = (step: 'step1' | 'step2', change: Partial<StepAnswer['steps'][string]>): StepAnswer => ({
    steps: { ...ANSWER.steps, [step]: { ...ANSWER.steps[step]!, ...change } },
  });
  /** The problems with a one-step answer to a one-step case. */
  const problemsOf = (steps: string, action: string, ...checks: string[]) =>
    composeSpec(
      { ...input, testCase: read(`Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n${steps}`) },
      { steps: { step1: { actionCode: action, checkCode: checks } } },
    ).problems;
  const read = (text: string) => readTestCases(text)[0]!;

  it('puts the steps into one test that signs in, and the result passes the checks before a run', () => {
    const { code, problems } = composeSpec(input, ANSWER);
    expect(problems).toEqual([]);
    expect(code).toBe(`import { expect, test } from '../../../src/fixtures';

test.use({ targetName: 'saucedemo' });

test('Add a backpack to the cart', async ({ loginFlow, inventoryPage, cartPage }) => {
  await loginFlow.loginAs('standard');
  await test.step('1. Click Add to cart on Sauce Labs Backpack', async () => {
    await inventoryPage.addToCart('Sauce Labs Backpack');
    await expect(inventoryPage.header.cartBadge).toHaveText('1');
  });
  await test.step('2. Open the cart', async () => {
    await inventoryPage.header.openCart();
    await expect(cartPage.itemNames).toHaveText('Sauce Labs Backpack');
    await expect(cartPage.checkoutButton).toBeVisible();
  });
});
`);
    expect(preRunProblems(file, code, CASE, { targets: TARGETS, target: TARGETS[0] })).toEqual([]);
  });

  it('takes off a fence or a test.step the model added, a sign-in and a check already there', () => {
    const [one, two] = [ANSWER.steps.step1!, ANSWER.steps.step2!];
    const wrapped = {
      setupCode: "await loginFlow.loginAs('standard');",
      steps: {
        step1: { ...one, actionCode: `\`\`\`ts\n${one.actionCode} ${one.checkCode![0]}\n\`\`\`` },
        step2: { ...two, actionCode: `await test.step('2. Open', async () => {\n${two.actionCode}\n});` },
      },
    };
    expect(composeSpec(input, wrapped)).toEqual(composeSpec(input, ANSWER));
  });

  it('refuses a page object instead of statements, as nightly run 32 gave', () => {
    const page = "import type { Page } from '@playwright/test';\nexport class LoginPage extends BasePage {}";
    expect(composeSpec(input, answerWith('step1', { actionCode: page })).problems.join('\n')).toContain(
      'Step 1 has an import, a class or a test in it',
    );
  });

  it('holds the answer to one field per step and one check per expected result', () => {
    const schema = automateOutputSchema(CASE);
    expect(schema.safeParse(ANSWER).success).toBe(true);
    expect(schema.safeParse(answerWith('step2', { checkCode: ANSWER.steps.step1!.checkCode })).success).toBe(
      false,
    );
    expect(schema.safeParse({ steps: { step1: ANSWER.steps.step1 } }).success).toBe(false);
  });

  it('asks for setup only when a precondition needs more than a sign-in', () => {
    const extra = {
      ...CASE,
      preconditions: ['Signed in as standard_user with Sauce Labs Onesie in the cart'],
    };
    expect([needsSetup(CASE), needsSetup(extra)]).toEqual([false, true]);
    // On 28 Dec 2026 a model with nothing to set up declared variables nobody needed.
    expect(automateOutputSchema(extra).safeParse(ANSWER).success).toBe(false);
    const added = { ...ANSWER, setupCode: "await inventoryPage.addToCart('Sauce Labs Onesie');" };
    expect(composeSpec({ ...input, testCase: extra }, added).code).toContain(added.setupCode);
  });

  it('writes the sign-in of a step itself, and sends back a step that only checks', () => {
    const signIn = '1. Sign in as standard_user -> the title is Products';
    const tc = read(`Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n${signIn}`);
    const checks = ["await expect(inventoryPage.title).toHaveText('Products');"];
    const { code, problems } = composeSpec(
      { ...input, testCase: tc },
      { steps: { step1: { actionCode: '', checkCode: checks } } },
    );
    expect(problems).toEqual([]);
    expect(code).toContain("async () => {\n    await loginFlow.loginAs('standard');\n    await expect(");
    expect(
      problemsOf('1. Open the cart -> the cart is empty', '', 'await expect(rows).toHaveCount(0);'),
    ).toEqual(['Step 1 does not do its action: write the statement for "Open the cart" first.']);
  });

  it('sends back a check of a place in a list that finds the row by its name', () => {
    const check = (locator: string) =>
      problemsOf(
        '1. Sort by price -> the first product is the Onesie',
        "await inventoryPage.sortBy('lohi');",
        `await expect(${locator}).toContainText('Onesie');`,
      );
    expect(check("inventoryPage.card('Onesie').name")).toEqual([
      expect.stringContaining('with list.first()'),
    ]);
    expect(check('inventoryPage.cards.first()')).toEqual([]);
  });

  it('writes the check itself when the test case gives the exact text and the answer misses it', () => {
    const totals = (...checks: string[]) =>
      composeSpec(
        {
          ...input,
          testCase: read(
            'Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n1. Read the totals -> Tax: $2.40 and Total: $32.39',
          ),
        },
        { steps: { step1: { actionCode: '', checkCode: checks } } },
      );
    const { code, problems } = totals("await expect(checkoutPage.done).toHaveText('Thank you');");
    expect(problems).toEqual([]);
    expect(code).toContain("await expect(page.getByText('Tax: $2.40', { exact: true })).toBeVisible();");
    expect(code).toContain("await expect(page.getByText('Total: $32.39', { exact: true })).toBeVisible();");
    const madeUp = {
      ...input,
      site: { ...site, members: 'checkoutPage (fixture):\n  subtotal: Locator' },
      testCase: read('Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n1. Read it -> Tax: $2.40'),
    };
    const tax = (locator: string) =>
      composeSpec(madeUp, {
        steps: { step1: { actionCode: '', checkCode: [`await expect(${locator}).toContainText('$2.40');`] } },
      }).code;
    expect(tax('checkoutPage.tax')).toContain("page.getByText('Tax: $2.40', { exact: true })");
    expect(tax('checkoutPage.subtotal')).toContain('checkoutPage.subtotal');
    const heading = composeSpec(
      {
        ...input,
        testCase: read(
          'Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n1. Look at the page -> it has the title Products',
        ),
      },
      { steps: { step1: { actionCode: '', checkCode: ["await expect(page).toHaveTitle('Products');"] } } },
    );
    expect(heading.code).toContain(
      "await expect(page.getByText('Products', { exact: true })).toBeVisible();",
    );
    const good = "await expect(checkoutPage.totals).toContainText(['$2.40', '$32.39']);";
    expect(totals(good).code).toContain(good);
  });

  it("sends back a check of another step's text, and a missed value that only the page can place", () => {
    const other = problemsOf(
      '1. Read the page -> it is open',
      '',
      "await expect(done).toHaveText('Thank you');",
    );
    expect(other).toEqual([expect.stringContaining("checks the text 'Thank you', which it does not expect")]);
    const badge = problemsOf(
      '1. Look at the cart -> the badge shows 2',
      '',
      'await expect(badge).toBeVisible();',
    );
    expect(badge).toEqual([expect.stringContaining("toContainText('2')")]);
  });

  it('looks for each thing that must be listed by its name, and leaves a count alone', () => {
    const count = 'await expect(rows).toHaveCount(2);';
    const body = (expected: string) =>
      composeSpec(
        {
          ...input,
          testCase: read(
            `Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n1. Look at the list -> ${expected}`,
          ),
        },
        { steps: { step1: { actionCode: '', checkCode: [count] } } },
      ).code;
    expect(body('Red Shirt and Blue Hat are listed')).toMatch(/'Red Shirt'[\s\S]*'Blue Hat'/);
    // The count stays: "only" needs it beside the name.
    expect(body('Only Red Shirt is listed')).toMatch(/toHaveCount\(2\);[\s\S]*'Red Shirt'/);
    expect(body('the overview lists Red Shirt')).toContain("getByText('Red Shirt', { exact: true })");
    expect(body('Both hats are listed')).toContain(count);
    expect(body('six products are listed')).toContain(count);
  });

  it('puts an action on its locator', () => {
    const { code } = composeSpec(
      input,
      answerWith('step1', { actionCode: "await page.fill(page.getByLabel('New'), 'milk');" }),
    );
    expect(code).toContain("await page.getByLabel('New').fill('milk');");
  });

  it('takes a tag used as a role for the text it holds, and a wait for no action', () => {
    const check = "await expect(cards.first().getByRole('span', { name: '$7.99' })).toBeVisible();";
    const { code } = composeSpec(input, answerWith('step1', { checkCode: [check] }));
    expect(code).toContain("await expect(cards.first().getByText('$7.99')).toBeVisible();");
    expect(
      problemsOf(
        '1. Click Login -> nothing is left',
        'await error.waitFor();',
        'await expect(rows).toHaveCount(0);',
      ),
    ).toEqual([expect.stringContaining('does not do its action')]);
  });

  it('sends back a click on something other than the control the step names', () => {
    const click = (action: string) =>
      problemsOf('1. Click "Add to cart" -> nothing is left', action, 'await expect(rows).toHaveCount(0);');
    expect(click('await rows.first().click();')).toEqual([
      'Step 1 must click "Add to cart" itself: find it by that name.',
    ]);
    expect(click('await card.addToCart.click();')).toEqual([]);
    expect(click("await page.getByRole('button', { name: 'Add to cart' }).click();")).toEqual([]);
  });

  it("sends back a click that is another step's work, and counts one a method makes", () => {
    const tc = {
      ...read(
        'Title: A case\nPage: https://www.saucedemo.com/\n\nPreconditions:\n- Signed in as standard_user with Red Shirt in the cart\n\nSteps:\n1. Open the cart and click Checkout -> the form is shown\n2. Fill in the form and click Continue -> the overview is shown',
      ),
    };
    const problems = (setupCode: string, first: string, second: string) =>
      composeSpec(
        { ...input, testCase: tc },
        {
          setupCode,
          steps: {
            step1: { actionCode: first, checkCode: ['await expect(form).toBeVisible();'] },
            step2: { actionCode: second, checkCode: ['await expect(overview).toBeVisible();'] },
          },
        },
      ).problems;
    const add = "await inventoryPage.addToCart('Red Shirt');";
    const checkout = 'await cartPage.checkoutButton.click();';
    const fill = "await checkoutPage.fillCustomer({ firstName: 'Ada' });";
    expect(problems(add, checkout, fill)).toEqual([]);
    // A later step that clicks an earlier step's control is not moved back: the page has moved on.
    expect(problems(add, checkout, `${fill}\n${checkout}`)).toEqual([
      expect.stringContaining('Step 2 clicks Checkout, which is the work of step 1'),
    ]);
  });

  it('moves an early click, and what follows it, to the step that names it', () => {
    const steps = (preconditions: string, list: string, codes: string[], setupCode?: string) => {
      const tc = read(`Title: A case\nPage: https://www.saucedemo.com/\n\n${preconditions}Steps:\n${list}`);
      const answer = Object.fromEntries(codes.map((actionCode, i) => [`step${i + 1}`, { actionCode }]));
      const { code, problems } = composeSpec({ ...input, testCase: tc }, { setupCode, steps: answer });
      expect(problems).toEqual([]);
      // The body of the test alone, one trimmed line each, with the steps' own lines shortened.
      const body = code.split('\n').slice(code.split('\n').findIndex((l) => l.startsWith("test('")) + 1);
      return body
        .map((l) => l.trim().replace(/^await test\.step\('(\d+).*/, '$1:'))
        .filter((l) => l && l !== '});');
    };
    const login = 'await loginPage.loginButton.click();';
    const wait = 'await loginPage.error.waitFor();';
    const empty = "await loginPage.username.fill('');";
    expect(
      steps('', '1. Leave the name empty\n2. Click Login', [`${empty}\n${login}\n${wait}`, wait]),
    ).toEqual(["await page.goto(targetUrl('saucedemo', '/'));", '1:', empty, '2:', login, wait]);

    // SD-E10 on 29 Dec 2026: the first step did the whole order and the others repeated it.
    const add = "await inventoryPage.addToCart('Red Shirt');";
    const checkout = 'await cartPage.checkoutButton.click();';
    const fill = "await checkoutPage.fillCustomer({ firstName: 'Ada' });";
    const finish = 'await checkoutPage.finishButton.click();';
    const signedIn = 'Preconditions:\n- Signed in as standard_user\n\n';
    const order = '1. Add Red Shirt\n2. Check out\n3. Click Finish';
    expect(steps(signedIn, order, [[add, checkout, fill, finish].join('\n'), fill, finish])).toEqual([
      "await loginFlow.loginAs('standard');",
      '1:',
      add,
      '2:',
      checkout,
      fill,
      '3:',
      finish,
    ]);

    // C202: the setup did the first step's click, and the first step did the second's.
    const inCart = 'Preconditions:\n- Signed in as standard_user with Red Shirt in the cart\n\n';
    const go = 'await checkoutPage.continueButton.click();';
    const form = '1. Open the cart and click Checkout\n2. Click Continue';
    expect(steps(inCart, form, [go, go], `${add}\n${checkout}`)).toEqual([
      "await loginFlow.loginAs('standard');",
      add,
      '1:',
      checkout,
      '2:',
      go,
    ]);
  });

  it('asks a row found by one text to contain the other, not to be it', () => {
    const row = (text: string) =>
      composeSpec(
        input,
        answerWith('step1', {
          checkCode: [`await expect(cards.filter({ hasText: 'Onesie' })).toHaveText('${text}');`],
        }),
      ).code;
    expect(row('$7.99')).toContain("toContainText('$7.99')");
    expect(row('Onesie')).toContain("toHaveText('Onesie')");
  });

  it('asks for one check for each fact of an API step, about the field it names', () => {
    const tc = read(
      'Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n1. Send GET /booking/1 -> The status is 200 and the firstname is the one sent',
    );
    const get =
      "const response = await request.get('/booking/1');\nconst body = (await response.json()) as { firstname: string };";
    const status = 'expect(response.status()).toBe(200);';
    const answer = (...checkCode: string[]) => ({ steps: { step1: { actionCode: get, checkCode } } });
    expect(automateOutputSchema(tc).safeParse(answer(status)).success).toBe(false);
    const problems = (check: string) =>
      composeSpec({ ...input, testCase: tc }, answer(status, check)).problems;
    expect(problems("expect(body.firstname).toBe('Ada');")).toEqual([]);
    expect(problems('expect(response.ok()).toBe(true);')).toEqual([
      expect.stringContaining('check the firstname of the answer'),
    ]);
    expect(problems('expect(body.firstname).toBeDefined();')).toEqual([
      expect.stringContaining('compare it'),
    ]);
  });

  it('replaces the whole text when a step double-clicks it to change it', () => {
    const list = '1. Double-click Buy milk, change it to "Buy oat milk" and press Enter';
    const tc = read(`Title: A case\nPage: https://demo.playwright.dev/todomvc/\n\nSteps:\n${list}`);
    const row = "page.getByText('Buy milk')";
    const compose = (typing: string) =>
      composeSpec(
        { ...input, testCase: tc },
        {
          steps: {
            step1: { actionCode: `await ${row}.dblclick();\n${typing}\nawait page.keyboard.press('Enter');` },
          },
        },
      ).code;
    const whole =
      /dblclick\(\);\s+await page\.keyboard\.press\('ControlOrMeta\+a'\);\s+await page\.keyboard\.type\('Buy oat milk'\);\s+await page\.keyboard\.press\('Enter'\);/;
    // TODO-E06 on 28 Dec 2026: typing the difference gave "Buy milk oat milk".
    expect(compose("await page.keyboard.type(' oat milk');")).toMatch(whole);
    expect(compose(`await ${row}.fill('Buy oat milk');`)).toMatch(whole);
    const box = "await page.getByRole('textbox', { name: 'Edit' }).fill('Buy oat milk');";
    expect(compose(box)).toContain(box);
  });

  it('sends back a tick that is not on the box of its own row', () => {
    const tick = (action: string) =>
      problemsOf(
        '1. Tick the box beside milk -> nothing is left',
        action,
        'await expect(rows).toHaveCount(0);',
      );
    const wrong = [expect.stringContaining('must tick a box')];
    expect(tick("await page.getByText('milk').click();")).toEqual(wrong);
    expect(tick("await page.getByRole('checkbox').check();")).toEqual(wrong);
    expect(tick("await page.getByText('milk').getByRole('checkbox').check();")).toEqual(wrong);
    expect(tick("await rows.filter({ hasText: 'milk' }).getByRole('checkbox').check();")).toEqual([]);
  });

  it('sends back a step that goes to the next page instead of clicking', () => {
    const { problems } = composeSpec(input, answerWith('step1', { actionCode: 'await cartPage.goto();' }));
    expect(problems).toContainEqual(expect.stringContaining('without goto()'));
  });

  it('opens the page itself unless a precondition or the first step signs in', () => {
    const open = (text: string) => openingLines(read(text), TARGETS[0]!, site);
    const head = 'Title: A case\nPage: https://www.saucedemo.com/';
    expect(open(`${head}\n\nSteps:\n1. Click Login -> an error is shown`)).toEqual([
      "await page.goto(targetUrl('saucedemo', '/'));",
    ]);
    expect(open(`${head}\n\nSteps:\n1. Sign in as standard_user -> the products are shown`)).toEqual([]);
    expect(open(`${head}\n\nSteps:\n1. Send GET /ping -> the status is 201`)).toEqual([]);
  });

  it('asks again after an answer that is not JSON', async () => {
    const script = scriptedModel([{ text: '{ "steps": {' }, { answer: ANSWER }]);
    const model = { model: script.model, label: 'mock' };
    const result = await writeTestCaseSpec(input, async () => ({ ok: true }), { model });
    expect(result).toMatchObject({ status: 'passed', attempts: 2 });
  });

  it('asks only for the steps, then shows the model its own spec and the errors', async () => {
    const script = scriptedModel([
      { answer: answerWith('step1', { actionCode: 'await cartPage.goto();' }) },
      { answer: ANSWER },
    ]);
    const log = new MemoryRunLog();
    const checked: string[] = [];
    const result = await writeTestCaseSpec(
      input,
      async (code) => {
        checked.push(code);
        return { ok: true };
      },
      { model: { model: script.model, label: 'mock' }, log },
    );
    expect(result).toMatchObject({ status: 'passed', attempts: 2 });
    // The first answer had a problem of its own, so nothing was linted or run for it.
    expect(checked).toHaveLength(1);
    const [first, second] = script.prompts.map((p) => JSON.stringify(p));
    expect(first).toContain('You write the statements inside the steps');
    expect(first).toContain("Already done before step 1: await loginFlow.loginAs('standard');");
    expect(second).toContain('without goto()');
    expect(second).toContain('<previous-spec>');
    expect(log.records[0]!.prompt).toMatch(/^automate@\d+$/);
  });
});
