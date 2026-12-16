// The test case reader (Phase 11, Sprint A4): each format a tester pastes becomes the same checked
// test case, with the expected results kept beside the step they belong to.
import { describe, expect, it } from 'vitest';
import {
  detectTestCaseFormat,
  expectedCount,
  readTestCaseRows,
  readTestCases,
  renderTestCase,
  testCaseSchema,
} from '../src';

const PLAIN = `Title: Add a backpack to the cart
ID: SD-101
Tags: @smoke, cart
Page: https://www.saucedemo.com/

Preconditions:
- Signed in as standard_user

Steps:
1. Open the products page
2. Click "Add to cart" on Sauce Labs Backpack -> the cart badge shows 1
3. Open the cart
   Expected: the backpack is listed with price $29.99
4. Click Checkout
   Data: first name Ada, last name Lovelace, postcode 10001

Expected result:
- The checkout form opens`;

describe('readTestCases: plain manual steps', () => {
  it('reads the title, id, tags, page, preconditions and steps with their expected results', () => {
    const [tc] = readTestCases(PLAIN, { source: 'add-backpack.md' });
    expect(tc).toMatchObject({
      id: 'SD-101',
      title: 'Add a backpack to the cart',
      format: 'plain',
      source: 'add-backpack.md',
      url: 'https://www.saucedemo.com/',
      preconditions: ['Signed in as standard_user'],
      tags: ['@smoke', 'cart'],
      expected: ['The checkout form opens'],
    });
    expect(tc!.steps.map((s) => s.action)).toEqual([
      'Open the products page',
      'Click "Add to cart" on Sauce Labs Backpack',
      'Open the cart',
      'Click Checkout',
    ]);
    expect(tc!.steps[1]!.expected).toEqual(['the cart badge shows 1']);
    expect(tc!.steps[2]!.expected).toEqual(['the backpack is listed with price $29.99']);
    expect(tc!.steps[3]!.data).toBe('first name Ada, last name Lovelace, postcode 10001');
    expect(expectedCount(tc!)).toBe(3);
    expect(tc!.notes).toEqual([]);
  });

  it('pairs numbered expected results with the steps of the same number', () => {
    const [tc] = readTestCases(
      [
        'Sort by price',
        'Steps:',
        '1. Sign in',
        '2. Choose "Price (low to high)"',
        'Expected results:',
        '1. The products page opens',
        '2. The cheapest item is first',
      ].join('\n'),
    );
    expect(tc!.title).toBe('Sort by price');
    expect(tc!.steps.map((s) => s.expected)).toEqual([
      ['The products page opens'],
      ['The cheapest item is first'],
    ]);
    expect(tc!.expected).toEqual([]);
  });

  it('reads numbered lines with no headings, and a "Verify" step as what to expect', () => {
    const [tc] = readTestCases(
      'Locked out user\n1. Sign in as locked_out_user\n2. Verify that an error says the user is locked out',
    );
    expect(tc!.title).toBe('Locked out user');
    expect(tc!.steps[1]!.expected).toEqual(['an error says the user is locked out']);
  });

  it('says when nothing can be checked, and when no page is named', () => {
    const [tc] = readTestCases('Steps:\n1. Open the menu\n2. Click About');
    expect(tc!.notes.join(' ')).toMatch(/No expected result/);
    expect(tc!.notes.join(' ')).toMatch(/No page address/);
    expect(tc!.notes.join(' ')).toMatch(/No title/);
  });

  it('reads several cases split by a line of dashes, with unique ids', () => {
    const cases = readTestCases('Same name\n1. Open -> it opens\n---\nSame name\n1. Close -> it closes');
    expect(cases.map((c) => c.id)).toEqual(['same-name', 'same-name-2']);
  });
});

const FEATURE = `@ui
Feature: Cart on https://www.saucedemo.com/

  Background:
    Given I am signed in as "standard_user"

  @smoke
  Scenario: Add one item
    When I add "Sauce Labs Backpack" to the cart
    Then the cart badge shows "1"
    And the button says "Remove"

  Scenario Outline: Sort the products
    Given I am on the products page
    When I sort by "<order>"
    Then the first product is "<first>"

    Examples:
      | order               | first                   |
      | Price (low to high) | Sauce Labs Onesie       |
      | Name (Z to A)       | Test.allTheThings() T-Shirt (Red) |
`;

describe('readTestCases: Gherkin', () => {
  it('makes one case per scenario and per Examples row, Givens as preconditions, Thens as expectations', () => {
    const cases = readTestCases(FEATURE, { source: 'cart.feature' });
    expect(cases).toHaveLength(3);
    const [add, sortA, sortB] = cases;
    expect(add).toMatchObject({
      title: 'Add one item',
      format: 'gherkin',
      url: 'https://www.saucedemo.com/',
      preconditions: ['I am signed in as "standard_user"'],
      tags: ['@ui', '@smoke'],
    });
    expect(add!.steps).toEqual([
      {
        n: 1,
        action: 'I add "Sauce Labs Backpack" to the cart',
        expected: ['the cart badge shows "1"', 'the button says "Remove"'],
      },
    ]);
    expect(sortA!.title).toBe('Sort the products (example 1)');
    expect(sortA!.preconditions).toEqual(['I am signed in as "standard_user"', 'I am on the products page']);
    expect(sortA!.steps[0]).toMatchObject({
      action: 'I sort by "Price (low to high)"',
      expected: ['the first product is "Sauce Labs Onesie"'],
    });
    expect(sortB!.steps[0]!.action).toBe('I sort by "Name (Z to A)"');
  });

  it('turns a scenario with only Given and Then into one step', () => {
    const [tc] = readTestCases('Scenario: Home page\n  Given I open the home page\n  Then I see "Swag Labs"');
    expect(tc!.preconditions).toEqual([]);
    expect(tc!.steps).toEqual([{ n: 1, action: 'I open the home page', expected: ['I see "Swag Labs"'] }]);
  });
});

describe('readTestCases: sheets', () => {
  it('reads a TestRail export with one step per row', () => {
    const csv = [
      'ID,Title,Section,Preconditions,Steps (Step),Steps (Expected Result)',
      'C11,Sign in,Login,User exists,Enter standard_user and secret_sauce,',
      ',,,,Click Login,The products page opens',
      'C12,Locked out,Login,,Sign in as locked_out_user,"An error says ""locked out"""',
    ].join('\n');
    const cases = readTestCases(csv, { source: 'testrail.csv' });
    expect(cases.map((c) => [c.id, c.format, c.steps.length])).toEqual([
      ['C11', 'testrail', 2],
      ['C12', 'testrail', 1],
    ]);
    expect(cases[0]!.preconditions).toEqual(['User exists']);
    expect(cases[0]!.steps[1]!.expected).toEqual(['The products page opens']);
    expect(cases[1]!.steps[0]!.expected).toEqual(['An error says "locked out"']);
  });

  it("splits TestRail's text template on the step numbers", () => {
    const csv = [
      'ID,Title,Steps,Expected Result,Section',
      'C7,Checkout,"1. Add the backpack\n2. Open the cart\n3. Click Checkout","2. The backpack is listed\n3. The form opens\nThe order can be placed",Shop',
    ].join('\n');
    const [tc] = readTestCases(csv, { source: 'c7.csv' });
    expect(tc!.steps.map((s) => s.expected)).toEqual([
      [],
      ['The backpack is listed'],
      ['The form opens The order can be placed'],
    ]);
  });

  it('reads an Xray CSV file, grouping steps by test id', () => {
    const csv = [
      'TCID,Test Summary,Action,Data,Expected Result',
      '1,Book a room,Create a booking,"firstname Ada, 2 nights",The booking id is returned',
      '1,,Get the booking,,The name is Ada',
      '2,Delete a booking,Delete it without a token,,The answer is 403',
    ].join('\n');
    const cases = readTestCases(csv, { source: 'xray.csv' });
    expect(cases.map((c) => [c.id, c.title, c.format])).toEqual([
      ['1', 'Book a room', 'xray'],
      ['2', 'Delete a booking', 'xray'],
    ]);
    expect(cases[0]!.steps[0]).toEqual({
      n: 1,
      action: 'Create a booking',
      data: 'firstname Ada, 2 nights',
      expected: ['The booking id is returned'],
    });
  });

  it('refuses a sheet with no steps or expected column, naming its columns', () => {
    expect(() => readTestCases('Name,Owner\nA,B', { format: 'csv' })).toThrow(
      /no column for the steps.*Name, Owner/,
    );
  });

  it('reads Excel rows the CLI hands it as the excel format', () => {
    const cases = readTestCaseRows(
      [
        { 'Test Case': 'Filter', Step: 'Open the menu', 'Expected Result': 'The menu opens' },
        { 'Test Case': '', Step: 'Click All Items', 'Expected Result': 'The products show' },
      ],
      'cases.xlsx',
    );
    expect(cases[0]).toMatchObject({ format: 'excel', title: 'Filter', id: 'filter' });
    expect(cases[0]!.steps).toHaveLength(2);
  });
});

describe('readTestCases: Xray JSON', () => {
  it("reads exported tests and the import format's testInfo", () => {
    const json = JSON.stringify([
      {
        testKey: 'QA-7',
        summary: 'Get a booking',
        labels: ['api'],
        steps: [{ action: 'GET /booking/1', data: '', result: 'The answer is 200' }],
      },
      { testInfo: { summary: 'Ping', steps: [{ action: 'GET /ping', result: '201 Created' }] } },
    ]);
    const cases = readTestCases(json, { source: 'xray.json' });
    expect(cases.map((c) => [c.id, c.title, c.tags])).toEqual([
      ['QA-7', 'Get a booking', ['api']],
      ['ping', 'Ping', []],
    ]);
    expect(cases[1]!.steps[0]!.expected).toEqual(['201 Created']);
  });

  it('refuses JSON that is not an Xray test', () => {
    expect(() => readTestCases('{"name":"x"}')).toThrow(/not an Xray test/);
  });
});

describe('detectTestCaseFormat and limits', () => {
  it('decides from the file name first, then the text', () => {
    expect(detectTestCaseFormat('anything', 'a.feature')).toBe('gherkin');
    expect(detectTestCaseFormat('Feature: x\nScenario: y')).toBe('gherkin');
    expect(detectTestCaseFormat('Title,Step,Expected\na,b,c')).toBe('csv');
    expect(detectTestCaseFormat('[{"summary":"x"}]')).toBe('xray');
    expect(detectTestCaseFormat('1. Open the page')).toBe('plain');
  });

  it('refuses empty text, text with no steps and text that is too long', () => {
    expect(() => readTestCases('  ')).toThrow(/empty/);
    expect(() => readTestCases('Just a sentence with no steps')).toThrow(/No steps were found in paste/);
    expect(() => readTestCases('Feature: x')).toThrow(/No steps were found/);
    expect(() => readTestCases('x'.repeat(200_001))).toThrow(RangeError);
  });

  it('cleans an id the schema would refuse', () => {
    const [tc] = readTestCases('ID: ../../etc passwd\nTitle: Odd id\n1. Open -> it opens');
    expect(tc!.id).toBe('etc');
    expect(testCaseSchema.safeParse(tc).success).toBe(true);
  });
});

describe('renderTestCase', () => {
  it('shows every step, its data and what to expect, then the notes to check', () => {
    const [tc] = readTestCases(PLAIN, { source: 'add-backpack.md' });
    const text = renderTestCase(tc!);
    expect(text).toContain('# Add a backpack to the cart');
    expect(text).toContain('Id: SD-101. Read from add-backpack.md as manual steps.');
    expect(text).toContain(
      '2. Click "Add to cart" on Sauce Labs Backpack\n   - Expect: the cart badge shows 1',
    );
    expect(text).toContain('   - Data: first name Ada, last name Lovelace, postcode 10001');
    expect(text).toContain('## Expected at the end\n\n- The checkout form opens');
    expect(text).not.toContain('## Check these');
  });
});

describe('reading text full of punctuation', () => {
  it('drops the punctuation that ends a sentence from a page address', () => {
    const [tc] = readTestCases('Title: Home\n1. Open https://www.saucedemo.com/!!! -> it opens');
    expect(tc!.url).toBe('https://www.saucedemo.com/');
  });

  it('reads quickly past thousands of exclamation marks, and leaves out an address too long to open', () => {
    const started = Date.now();
    const [tc] = readTestCases(
      `Title: Loud\n1. Open https://www.saucedemo.com/${'!'.repeat(50_000)}a -> it opens.`,
    );
    expect(tc!.url).toBeUndefined();
    expect(tc!.notes.join(' ')).toMatch(/No page address/);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
