// From a read test case to a checked spec (Phase 11, Sprint A4): mapping onto this repository, the
// step-to-assertion map, the checks before any run, and the step writer.
import { describe, expect, it } from 'vitest';
import {
  assertionMap,
  classApi,
  classMembers,
  composeSpec,
  dataTypes,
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
  };
  const input: StepWriterInput = { testCase: CASE, target: TARGETS[0]!, site, file };
  const ANSWER: StepAnswer = {
    setup: '',
    steps: [
      {
        n: 1,
        code: "await inventoryPage.addToCart('Sauce Labs Backpack');\nawait expect(inventoryPage.header.cartBadge).toHaveText('1');",
      },
      {
        n: 2,
        code: "await inventoryPage.header.openCart();\nawait expect(cartPage.itemNames).toHaveText('Sauce Labs Backpack');\nawait expect(cartPage.checkoutButton).toBeVisible();",
      },
    ],
  };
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

  it('takes off a fence or a test.step the model added, and a sign-in that is already done', () => {
    const wrapped = {
      setup: "await loginFlow.loginAs('standard');",
      steps: [
        { n: 1, code: `\`\`\`ts\n${ANSWER.steps[0]!.code}\n\`\`\`` },
        { n: 2, code: `await test.step('2. Open', async () => {\n${ANSWER.steps[1]!.code}\n});` },
      ],
    };
    expect(composeSpec(input, wrapped)).toEqual(composeSpec(input, ANSWER));
  });

  it('asks for setup only when a precondition needs more than a sign-in', () => {
    const extra = {
      ...CASE,
      preconditions: ['Signed in as standard_user with Sauce Labs Onesie in the cart'],
    };
    expect([needsSetup(CASE), needsSetup(extra)]).toEqual([false, true]);
    // Run on 28 Dec 2026: with nothing to set up, the model declared variables nobody needed.
    const invented = { ...ANSWER, setup: "let user: SauceUser = 'standard';" };
    expect(composeSpec(input, invented).code).not.toContain('SauceUser');
    const added = { ...ANSWER, setup: "await inventoryPage.addToCart('Sauce Labs Onesie');" };
    expect(composeSpec({ ...input, testCase: extra }, added).code).toContain(added.setup);
  });

  it('writes the sign-in of a step itself, and sends back a step that only checks', () => {
    const tc = read(
      'Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n1. Sign in as standard_user -> the title is Products\n2. Open the cart -> the cart is empty',
    );
    const only = (n: number) => ({ n, code: 'await expect(inventoryPage.title).toBeVisible();' });
    const { code, problems } = composeSpec(
      { ...input, testCase: tc },
      { setup: '', steps: [only(1), only(2)] },
    );
    expect(code).toContain("async () => {\n    await loginFlow.loginAs('standard');\n    await expect(");
    expect(problems).toEqual([
      'Step 2 does not do its action: write the statement for "Open the cart" first.',
    ]);
  });

  it('sends back a check of a place in a list that finds the row by its name', () => {
    const tc = read(
      'Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n1. Sort by price -> the first product is the Onesie',
    );
    const check = (locator: string) =>
      composeSpec(
        { ...input, testCase: tc },
        {
          setup: '',
          steps: [
            {
              n: 1,
              code: `await inventoryPage.sortBy('lohi');\nawait expect(${locator}).toContainText('Onesie');`,
            },
          ],
        },
      ).problems;
    expect(check("inventoryPage.card('Onesie').name")).toEqual([
      expect.stringContaining('with list.first()'),
    ]);
    expect(check('inventoryPage.cards.first()')).toEqual([]);
  });

  it("sends back a step that misses its own values or checks another step's text", () => {
    const tc = read(
      'Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n1. Read the totals -> Tax: $2.40 and Total: $32.39',
    );
    const counter = read(
      'Title: A case\nPage: https://www.saucedemo.com/\n\nSteps:\n1. Look at the list -> the counter says 2 items left',
    );
    const count = { n: 1, code: 'await expect(rows).toHaveCount(2);' };
    expect(composeSpec({ ...input, testCase: counter }, { setup: '', steps: [count] }).problems).toEqual([
      expect.stringContaining('nothing in it checks 2 items left'),
    ]);
    const problems = (code: string) =>
      composeSpec({ ...input, testCase: tc }, { setup: '', steps: [{ n: 1, code }] }).problems;
    expect(
      problems(
        "await expect(checkoutPage.tax).toHaveText('Tax: $2.40');\nawait expect(checkoutPage.done).toHaveText('Thank you');",
      ),
    ).toEqual([
      expect.stringContaining('nothing in it checks $32.39'),
      expect.stringContaining("checks the text 'Thank you', which it does not expect"),
    ]);
    expect(
      problems(
        "await expect(checkoutPage.tax).toHaveText('Tax: $2.40');\nawait expect(checkoutPage.total).toHaveText('Total: $32.39');",
      ),
    ).toEqual([]);
  });

  it('puts an action on its locator, and sends back a tick that clicks the text', () => {
    const tc = read(
      'Title: A case\nPage: https://demo.playwright.dev/todomvc/\n\nSteps:\n1. Add milk -> it is listed\n2. Tick the box beside milk -> the counter says 0 items left',
    );
    const left = "await expect(page.getByText('0 items left')).toBeVisible();";
    const { code, problems } = composeSpec(
      { ...input, testCase: tc },
      {
        setup: '',
        steps: [
          {
            n: 1,
            code: "await page.fill(page.getByLabel('New'), 'milk');\nawait expect(rows).toHaveCount(1);",
          },
          { n: 2, code: `await page.getByText('milk').click();\n${left}` },
        ],
      },
    );
    expect(code).toContain("await page.getByLabel('New').fill('milk');");
    expect(problems).toEqual([expect.stringContaining('Step 2 must tick a box')]);
  });

  it('puts each statement on its own line, so every assertion is counted', () => {
    const joined = {
      ...ANSWER,
      steps: ANSWER.steps.map((s) => ({ ...s, code: s.code.replaceAll('\n', ' ') })),
    };
    expect(composeSpec(input, joined)).toEqual(composeSpec(input, ANSWER));
  });

  it('refuses a whole file, as nightly run 32 gave, and names a step that is missing', () => {
    const page = "import type { Page } from '@playwright/test';\nexport class LoginPage extends BasePage {}";
    const { problems } = composeSpec(input, { setup: '', steps: [{ n: 1, code: page }] });
    expect(problems.join('\n')).toContain('Step 2 is missing');
    expect(problems.join('\n')).toContain('Step 1 has an import, a class or a test in it');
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

  it('asks only for the steps, then shows the model its own spec and the errors', async () => {
    const script = scriptedModel([
      { answer: { ...ANSWER, steps: ANSWER.steps.slice(0, 1) } },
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
    // The first answer lacked a step, so nothing was linted or run for it.
    expect(checked).toHaveLength(1);
    const [first, second] = script.prompts.map((p) => JSON.stringify(p));
    expect(first).toContain('You write the statements inside the steps');
    expect(first).toContain("Already done before step 1: await loginFlow.loginAs('standard');");
    expect(second).toContain('Step 2 is missing');
    expect(second).toContain('<previous-spec>');
    expect(log.records[0]!.prompt).toMatch(/^automate@\d+$/);
  });
});
