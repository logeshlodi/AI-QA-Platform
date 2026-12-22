// Unit tests for the planner and generator agents and for repairing a generated spec.
import { describe, expect, it } from 'vitest';
import { generateSpec, MemoryRunLog, parsePlan, planPage, renderPlan, type TestPlan } from '../src';
import { scriptedModel } from './mock';

const SNAPSHOT = `- text: Swag Labs
- combobox "Sort":
  - option "Name (A to Z)" [selected]
  - option "Price (low to high)"
- link "Sauce Labs Backpack"
- button "Add to cart"`;

const PLAN: TestPlan = {
  title: 'Inventory page',
  overview: 'The product list after login: sorting, product links and the cart.',
  scenarios: [
    {
      title: 'Sort by price, low to high',
      steps: ['Choose "Price (low to high)" in the Sort box'],
      expected: ['The first product is the cheapest'],
    },
    {
      title: 'Add the backpack to the cart',
      steps: ['Click "Add to cart" on the backpack', 'Look at the cart badge'],
      expected: ['The badge shows 1', 'The button says Remove'],
    },
  ],
};

describe('planner', () => {
  it('turns the accessibility tree into a plan in Markdown, and reads it back', async () => {
    const { model, prompts } = scriptedModel([{ answer: PLAN }]);
    const log = new MemoryRunLog();
    const result = await planPage(
      {
        name: 'inventory',
        url: 'https://www.saucedemo.com/inventory.html',
        snapshot: SNAPSHOT,
        seed: 'tests/seed.spec.ts',
      },
      { model: { model, label: 'mock' }, log },
    );
    expect(result.markdown).toContain('### 2. Add the backpack to the cart');
    expect(result.markdown).toContain('**Seed:** `tests/seed.spec.ts`');
    expect(JSON.stringify(prompts[0])).toContain('<accessibility-tree>');
    expect(parsePlan(result.markdown!)).toEqual(PLAN);
    expect(log.records[0]).toMatchObject({ agent: 'planner', source: 'model' });
  });

  it('gives no plan without a model, and says why', async () => {
    const result = await planPage({ name: 'x', url: 'https://example.test', snapshot: SNAPSHOT });
    expect(result.plan).toBeUndefined();
    expect(result.reason).toMatch(/needs a model/);
  });

  it('reads a plan written by hand in the same layout', () => {
    const md = renderPlan(PLAN, { url: 'https://www.saucedemo.com/inventory.html' }).replace(
      '- The badge shows 1',
      '* The badge shows 1',
    );
    expect(parsePlan(md).scenarios[1]?.expected).toEqual(['The badge shows 1', 'The button says Remove']);
  });
});

describe("parsePlan reads Playwright's planner layout too", () => {
  // The shape Playwright's planner agent wrote on 23 Nov: groups, numbered scenarios, bold labels.
  const playwrightPlan = `# Test Plan: Inventory

## Application Overview

Six products.

## Starting State

**Seed:** \`tests/seed.spec.ts\`.

## Test Scenarios

### 1. Sorting

#### 1.1 Default sort is Name (A to Z)

**Seed:** \`tests/seed.spec.ts\`

**Steps:**
1. Read the active sort label.
2. Read all product names.

**Expected Results:**
- The active label is "Name (A to Z)".

### 2. Cart Badge

#### 2.1 No badge on a fresh session

**Steps:**
1. Look at the cart icon.

**Expected Results:**
- No badge is shown.

## Notes for the Generator

- Use the fixtures.
`;

  it('takes the numbered scenarios under each group, with their steps and expected results', () => {
    const plan = parsePlan(playwrightPlan);
    expect(plan.scenarios).toEqual([
      {
        title: 'Default sort is Name (A to Z)',
        steps: ['Read the active sort label.', 'Read all product names.'],
        expected: ['The active label is "Name (A to Z)".'],
      },
      {
        title: 'No badge on a fresh session',
        steps: ['Look at the cart icon.'],
        expected: ['No badge is shown.'],
      },
    ]);
  });
});

describe('generator', () => {
  const input = {
    scenario: PLAN.scenarios[1]!,
    file: 'tests/generated/add-backpack.spec.ts',
    url: 'https://www.saucedemo.com/inventory.html',
    examples: [{ path: 'tests/seed.spec.ts', code: "import { expect, test } from '../src/fixtures';" }],
  };
  const good =
    "import { expect, test } from '../../src/fixtures';\n\ntest('adds the backpack', async ({ page }) => { await expect(page).toHaveURL(/inventory/); });";

  it('returns the spec once it passes its check', async () => {
    const { model } = scriptedModel([{ answer: { code: good } }]);
    const checked: string[] = [];
    const result = await generateSpec(
      input,
      async (code) => {
        checked.push(code);
        return { ok: true };
      },
      { model: { model, label: 'mock' } },
    );
    expect(result).toMatchObject({ status: 'passed', attempts: 1, code: good });
    expect(checked).toEqual([good]);
  });

  it('sends the errors back once, then stops and reports', async () => {
    const script = scriptedModel([
      { answer: { code: `${good}\n// first` } },
      { answer: { code: `${good}\n// second` } },
    ]);
    const log = new MemoryRunLog();
    const result = await generateSpec(
      input,
      async () => ({ ok: false, errors: 'Playwright:\n  Error: locator.click: Timeout 5000ms exceeded' }),
      { model: { model: script.model, label: 'mock' }, log },
    );
    expect(result).toMatchObject({ status: 'failed', attempts: 2 });
    expect(JSON.stringify(script.prompts[1])).toContain('Timeout 5000ms exceeded');
    expect(JSON.stringify(script.prompts[1])).toContain('// first');
    expect(log.records[0]).toMatchObject({
      agent: 'generator',
      output: { status: 'failed', attempts: 2 },
      // The log keeps what went wrong, not the "Playwright:" heading above it.
      fallbackReason: 'Error: locator.click: Timeout 5000ms exceeded',
    });
  });

  it('strips a Markdown fence the model wrapped around the code', async () => {
    const { model } = scriptedModel([{ answer: { code: '```ts\n' + good + '\n```' } }]);
    const result = await generateSpec(input, async () => ({ ok: true }), { model: { model, label: 'mock' } });
    expect(result.code?.startsWith('import')).toBe(true);
    expect(result.code).not.toContain('```');
  });

  it('does nothing without a model', async () => {
    expect(await generateSpec(input, async () => ({ ok: true }))).toEqual({
      status: 'no-model',
      attempts: 0,
    });
  });
});

describe('repairSpec', () => {
  it('fixes the fixtures import depth for the spec folder', async () => {
    const { repairSpec } = await import('../src');
    expect(repairSpec("import { expect, test } from '../src/fixtures';", 'tests/generated/a.spec.ts')).toBe(
      "import { expect, test } from '../../src/fixtures';",
    );
    expect(repairSpec('import { test } from "../../../src/fixtures/index";', 'tests/a.spec.ts')).toBe(
      'import { test } from "../src/fixtures";',
    );
  });

  it('re-quotes titles that contain their own quote marks, and leaves good lines alone', async () => {
    const { repairSpec } = await import('../src');
    const code = [
      "    await test.step('click on the 'Sort products' combobox', async () => {",
      "  test('says \"hi\" and 'bye'', async ({ page }) => {",
      "  test.describe('Inventory', () => {",
      "    await page.getByRole('button', { name: 'Add to cart' }).click();",
    ].join('\n');
    expect(repairSpec(code, 'tests/generated/a.spec.ts').split('\n')).toEqual([
      '    await test.step("click on the \'Sort products\' combobox", async () => {',
      '  test(`says "hi" and \'bye\'`, async ({ page }) => {',
      "  test.describe('Inventory', () => {",
      "    await page.getByRole('button', { name: 'Add to cart' }).click();",
    ]);
  });

  it('drops a page object the spec imports but never uses (the nightly generator failure)', async () => {
    const { repairSpec } = await import('../src');
    const attempt = [
      "import { expect, test } from '../src/fixtures';",
      "import { InventoryPage } from '../../src/pages/saucedemo/inventory.page';",
      "import { CartPage, type CheckoutPage as Checkout } from '../../src/pages/saucedemo';",
      '',
      "test('sorts by price', async ({ inventoryPage }) => {",
      '  const cart: CartPage | undefined = undefined;',
      '  await expect(inventoryPage.items).toHaveCount(6);',
      '  expect(cart).toBeUndefined();',
      '});',
    ].join('\n');
    const fixed = repairSpec(attempt, 'tests/generated/eval-generator.spec.ts').split('\n');
    expect(fixed.slice(0, 3)).toEqual([
      "import { expect, test } from '../../src/fixtures';",
      "import { CartPage } from '../../src/pages/saucedemo';",
      '',
    ]);
    expect(fixed.join('\n')).not.toContain('InventoryPage');
  });

  it('keeps an import that is used, and the fixtures import even when nothing below uses it', async () => {
    const { dropUnusedImports } = await import('../src');
    const used = "import { InventoryPage } from './inventory.page';\nlet p: InventoryPage;";
    expect(dropUnusedImports(used)).toBe(used);
    const fixturesOnly = "import { expect, test } from '../../src/fixtures';\n";
    expect(dropUnusedImports(fixturesOnly)).toBe(fixturesOnly);
  });

  it('matches a name with $ in it as itself, not as a pattern', async () => {
    const { dropUnusedImports } = await import('../src');
    const used = "import { $page, $ } from './helpers';\n$page.reload();";
    expect(dropUnusedImports(used)).toBe("import { $page } from './helpers';\n$page.reload();");
  });

  it('turns the rejected attempt from the laptop into a file that parses', async () => {
    const { repairSpec } = await import('../src');
    const attempt =
      "import { expect, test } from '../src/fixtures';\n\n\ntest.describe('x', () => {\n  test('y', async ({ inventoryPage }) => {\n    await test.step('verify that the cart badge displays the number '1'', async () => {\n      await expect(inventoryPage.header.cartBadge).toHaveText('1');\n    });\n  });\n});";
    const fixed = repairSpec(attempt, 'tests/generated/main-happy-path.spec.ts');
    expect(fixed).toContain("from '../../src/fixtures'");
    expect(fixed).toContain(
      'await test.step("verify that the cart badge displays the number \'1\'", async () => {',
    );
    expect(fixed).not.toMatch(/\n\n\n/);
  });
});
