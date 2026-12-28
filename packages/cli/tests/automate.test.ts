// The automate command's first step (Phase 11, Sprint A4): a test case file is read, shown back and
// kept under .aiqa/automate/<id>/, whatever format it came in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  automateSpecFile,
  draftSpec,
  formatShowBack,
  frameworkKnowledge,
  mapForGeneration,
  readTestCaseFile,
  saveGeneration,
  saveTestCases,
  type WorkbookReader,
} from '../src';

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-automate-'));
}

describe('readTestCaseFile', () => {
  it('reads a text file by its extension', async () => {
    const dir = tmp();
    const file = path.join(dir, 'menu.feature');
    fs.writeFileSync(file, 'Scenario: Open the menu\n  When I open the menu\n  Then I see "All Items"\n');
    const [tc] = await readTestCaseFile(file);
    expect(tc).toMatchObject({ id: 'open-the-menu', format: 'gherkin', source: 'menu.feature' });
  });

  it('reads every sheet of a workbook that has test cases and names the ones it passed over', async () => {
    const dir = tmp();
    const file = path.join(dir, 'cases.xlsx');
    fs.writeFileSync(file, 'not read: the workbook reader is a stand-in');
    const workbook: WorkbookReader = async () => [
      { name: 'Cover', rows: [{ Owner: 'QA team' }] },
      {
        name: 'Login',
        rows: [
          {
            'Test Case': 'Sign in',
            Step: 'Sign in as standard_user',
            'Expected Result': 'The products page opens',
          },
          { 'Test Case': '', Step: 'Open the menu', 'Expected Result': null },
        ],
      },
    ];
    const cases = await readTestCaseFile(file, { readWorkbook: workbook });
    expect(cases.map((c) => [c.id, c.format, c.source, c.steps.length])).toEqual([
      ['sign-in', 'excel', 'cases.xlsx (Login)', 2],
    ]);
  });

  it('says why when no sheet has test cases, and refuses an old .xls file', async () => {
    const dir = tmp();
    const file = path.join(dir, 'empty.xlsx');
    fs.writeFileSync(file, '');
    await expect(
      readTestCaseFile(file, { readWorkbook: async () => [{ name: 'Notes', rows: [{ A: 'x' }] }] }),
    ).rejects.toThrow(/No test cases were found in empty.xlsx[\s\S]*Notes: .*no column for the steps/);
    const old = path.join(dir, 'old.xls');
    fs.writeFileSync(old, '');
    await expect(readTestCaseFile(old)).rejects.toThrow(/save it as .xlsx or CSV/);
  });
});

describe('saveTestCases and formatShowBack', () => {
  it('keeps each case as JSON and Markdown and shows it back with its counts', async () => {
    const root = tmp();
    const file = path.join(root, 'cart.md');
    fs.writeFileSync(file, 'Title: Add to cart\n1. Click Add to cart -> the badge shows 1\n2. Open the cart');
    const cases = await readTestCaseFile(file);
    const folders = saveTestCases(cases, path.join(root, '.aiqa', 'automate'));
    expect(folders).toEqual([path.join(root, '.aiqa', 'automate', 'add-to-cart')]);
    const saved = JSON.parse(fs.readFileSync(path.join(folders[0]!, 'testcase.json'), 'utf8'));
    expect(saved).toEqual(cases[0]);
    expect(fs.readFileSync(path.join(folders[0]!, 'testcase.md'), 'utf8')).toContain('# Add to cart');
    const text = formatShowBack(cases, folders, root);
    expect(text).toMatch(/^Read 1 test case\(s\)\./);
    expect(text).toContain('2 step(s) and 1 expected result(s)');
    expect(text).toContain(`Kept in ${path.join('.aiqa', 'automate', 'add-to-cart')}.`);
  });
});

describe('generating from a test case (aiqa automate --generate)', () => {
  const FRAMEWORK = path.resolve(__dirname, '..', '..', 'playwright-framework');
  const TARGETS = [
    { name: 'saucedemo', baseUrl: 'https://www.saucedemo.com' },
    { name: 'todomvc', baseUrl: 'https://demo.playwright.dev/todomvc' },
  ];

  async function sample() {
    const file = path.join(__dirname, '..', '..', '..', 'docs', 'examples', 'testcases', 'add-to-cart.md');
    return (await readTestCaseFile(file))[0]!;
  }

  it("maps the example onto SauceDemo's page objects and similar specs, generated ones left out", async () => {
    const known = frameworkKnowledge(FRAMEWORK);
    expect(known.specs.some((s) => s.path.startsWith('tests/generated/'))).toBe(false);
    expect(known.pageObjects.find((p) => p.fixture === 'inventoryPage')).toMatchObject({
      site: 'saucedemo',
      file: 'src/pages/saucedemo/inventory.page.ts',
    });
    const { mapping, site } = mapForGeneration(FRAMEWORK, await sample(), TARGETS);
    expect(mapping.target?.name).toBe('saucedemo');
    expect(mapping.pageObjects.map((p) => p.fixture)).toEqual(
      expect.arrayContaining(['inventoryPage', 'cartPage', 'checkoutPage']),
    );
    expect(mapping.needsSnapshot).toBe(false);
    expect(site.fixtures).toEqual(expect.arrayContaining(['loginFlow', 'inventoryPage']));
    // The header, which holds the cart badge, comes with the inventory page that uses it.
    expect(site.members).toContain('cartBadge: Locator // Cart badge');
    // The page object says what its methods click, so a spec does not click it again.
    expect(site.clicks['checkoutPage.fillCustomer']).toBe('checkoutPage.continueButton');
    expect(site.users).toMatchObject({ standard_user: 'standard' });
    // Whole files overflowed a small model's window and it lost its instructions; the list must stay short.
    expect(site.members.length).toBeLessThan(5_000);
    expect(site.members).not.toContain('secret_sauce');
  });

  it('writes an outline with every step and check when no model is set, and keeps the mapping', async () => {
    const tc = await sample();
    const { mapping } = mapForGeneration(FRAMEWORK, tc, TARGETS);
    const draft = draftSpec(tc, mapping);
    expect(draft).toContain("test.use({ targetName: 'saucedemo' });");
    expect(draft).toContain("await test.step('2. Click Add to cart on Sauce Labs Backpack'");
    expect(draft).toContain('// Check: the cart badge shows 1');
    const folder = tmp();
    const map = saveGeneration(folder, tc, { mapping, code: draft, specName: 'draft.spec.ts' });
    // An outline has no assertions yet: the map says so, step by step.
    expect(map?.complete).toBe(false);
    expect(fs.readdirSync(folder).sort()).toEqual([
      'assertion-map.json',
      'assertion-map.md',
      'draft.spec.ts',
      'mapping.json',
      'mapping.md',
    ]);
  });

  it('names a spec file the checks accept, whatever the id looks like', async () => {
    const tc = { ...(await sample()), id: 'PROJ-42.v2' };
    expect(automateSpecFile(tc)).toBe('tests/generated/automate/proj-42-v2.spec.ts');
  });
});
