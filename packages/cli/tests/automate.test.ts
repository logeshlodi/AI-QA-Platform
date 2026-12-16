// The automate command's first step (Phase 11, Sprint A4): a test case file is read, shown back and
// kept under .aiqa/automate/<id>/, whatever format it came in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatShowBack, readTestCaseFile, saveTestCases, type WorkbookReader } from '../src';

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
