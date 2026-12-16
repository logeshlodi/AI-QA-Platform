// From a read test case to a checked spec (Phase 11, Sprint A4): mapping onto this repository, the
// step-to-assertion map, the checks before any run, and the generator's prompt for a test case.
import { describe, expect, it } from 'vitest';
import {
  assertionMap,
  classMembers,
  fixtureClasses,
  formatAssertionMap,
  formatMapping,
  generateSpec,
  mapTestCase,
  MemoryRunLog,
  pickTarget,
  preRunProblems,
  rankSimilar,
  readTestCases,
  stepTitle,
  type TargetRef,
  testCaseScenario,
  withPreRunChecks,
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

describe('the generator, given a test case', () => {
  it('adds the step rules to its prompt and labels the prompt it used', async () => {
    const script = scriptedModel([{ answer: { code: GOOD } }]);
    const log = new MemoryRunLog();
    const result = await generateSpec(
      {
        scenario: testCaseScenario(CASE),
        file: 'tests/generated/automate/sd-101.spec.ts',
        examples: [],
        url: 'https://www.saucedemo.com/inventory.html',
      },
      async () => ({ ok: true }),
      { model: { model: script.model, label: 'mock' }, log, automate: true },
    );
    expect(result.status).toBe('passed');
    const sent = JSON.stringify(script.prompts[0]);
    expect(sent).toContain('Wrap each numbered step in its own await test.step');
    expect(sent).toContain('2. Open the cart');
    expect(log.records[0]!.prompt).toMatch(/^generator@\d+\+automate@\d+$/);
  });
});
