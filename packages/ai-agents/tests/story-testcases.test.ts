// Unit tests for writing test cases from a story, compared with a labelled set.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  asAction,
  asExpected,
  asPrecondition,
  MemoryRunLog,
  readTestCases,
  renderPlainTestCases,
  storyTestCases,
  withinLimit,
  wordingProblems,
  type TestCase,
} from '../src';
import { scriptedModel } from './mock';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const SORT = fs.readFileSync(path.join(ROOT, 'docs/examples/sort-products.feature'), 'utf8');
const LABELLED = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/testcases/sort-products.labelled.json'), 'utf8'),
) as { cases: Pick<TestCase, 'id' | 'title' | 'tags' | 'preconditions' | 'steps'>[]; questions: string[] };

const CART = `Story: Cart limit
As a shopper I want a cart so that I can buy several things

Acceptance criteria:
- The cart must hold at most 5 items
- Given I have 5 items in the cart When I add one more Then an error message is shown
- The page should load fast`;

const model = (turns: Parameters<typeof scriptedModel>[0]) => ({
  label: 'scripted',
  model: scriptedModel(turns).model,
});
const shape = (cases: TestCase[]) =>
  cases.map(({ id, title, tags, preconditions, steps }) => ({ id, title, tags, preconditions, steps }));

describe('test cases from a story', () => {
  it('matches the labelled set for docs/examples/sort-products.feature, rules only', async () => {
    const result = await storyTestCases(SORT, { source: 'docs/examples/sort-products.feature' });
    expect(result.source).toBe('rules');
    expect(shape(result.cases)).toEqual(LABELLED.cases);
    expect(result.questions).toEqual(LABELLED.questions);
    expect(
      result.cases.every((c) => c.format === 'gherkin' && c.source === 'docs/examples/sort-products.feature'),
    ).toBe(true);
  });

  it('writes a file `aiqa automate` reads back into the same cases', async () => {
    const { cases } = await storyTestCases(CART);
    const back = readTestCases(renderPlainTestCases(cases), { source: 'cart.txt' });
    expect(shape(back)).toEqual(shape(cases));
  });

  it('adds a boundary case for each number limit, and keeps what the story leaves open with its case', async () => {
    const { cases, questions } = await storyTestCases(CART);
    expect(cases.map((c) => c.id)).toEqual([
      'cart-limit-ac1',
      'cart-limit-ac1-limit1',
      'cart-limit-ac2',
      'cart-limit-ac3',
    ]);
    const limit = cases[1]!;
    expect(limit.tags).toEqual(['@AC1', '@boundary']);
    expect(limit.steps.map((s) => [s.data, s.expected[0]!.split(':')[0]])).toEqual([
      ['4 items', 'It is accepted'],
      ['5 items', 'It is accepted'],
      ['6 items', 'It is not accepted'],
    ]);
    // What happens past the limit is not in the story: the case says so instead of guessing.
    expect(limit.notes[0]).toContain('does not say what happens outside');
    expect(cases[3]!.notes[0]).toContain('"fast"');
    expect(questions).toHaveLength(2);
  });

  it('words steps for a tester, by rules', () => {
    expect(asPrecondition('I am logged in')).toBe('The user is logged in');
    expect(asPrecondition('I have 5 items')).toBe('The user has 5 items');
    expect(asAction('I sort the products')).toBe('Sort the products');
    expect(asAction('the user clicks Pay')).toBe('The user clicks Pay');
    expect(asExpected('I should see the total')).toBe('The total');
    const range = { op: 'range' as const, value: 1, to: 99, text: 'between 1 and 99', boundaries: [] };
    expect([0, 1, 99, 100].map((v) => withinLimit(range, v))).toEqual([false, true, true, false]);
  });

  it("uses the model's wording when it changes no substance", async () => {
    const log = new MemoryRunLog();
    const { cases } = await storyTestCases(SORT);
    const answer = {
      cases: cases.map((c) => ({
        id: c.id,
        title: `${c.title} (sort)`,
        preconditions: ['The shopper is signed in and on the products page'],
        steps: c.steps.map((s) => ({ ...s, action: `In the sort menu, ${s.action.toLowerCase()}` })),
      })),
    };
    const result = await storyTestCases(SORT, { model: model([{ answer }]), log });
    expect(result.source).toBe('model');
    expect(result.cases[0]!.preconditions).toEqual(['The shopper is signed in and on the products page']);
    expect(result.cases[0]!.tags).toEqual(['@AC1']); // ids and tags stay the rules'
    expect(log.records[0]!.prompt).toBe('testcases@1');
  });

  it("refuses wording that adds a step, drops the condition id or invents a number, and keeps the rules'", async () => {
    const { cases } = await storyTestCases(CART);
    const words = (c: TestCase) => ({
      id: c.id,
      title: c.title,
      preconditions: c.preconditions,
      steps: c.steps.map(({ n, action, expected }) => ({ n, action, expected })),
    });
    const extraStep = {
      cases: cases.map((c, i) =>
        i === 0
          ? { ...words(c), steps: [...words(c).steps, { n: 2, action: 'Pay', expected: [] }] }
          : words(c),
      ),
    };
    expect(wordingProblems(cases, extraStep, CART)).toEqual(['cart-limit-ac1: 2 steps, not 1']);
    const newNumber = {
      cases: cases.map((c, i) => (i === 2 ? { ...words(c), title: 'AC2: add a 7th item' } : words(c))),
    };
    expect(wordingProblems(cases, newNumber, CART)).toEqual(['cart-limit-ac2: numbers not in the story (7)']);
    const noId = {
      cases: cases.map((c, i) => (i === 3 ? { ...words(c), title: 'The page loads fast' } : words(c))),
    };
    expect(wordingProblems(cases, noId, CART)).toEqual(['cart-limit-ac3: title drops AC3']);
    const result = await storyTestCases(CART, { model: model([{ answer: extraStep }]) });
    expect(result.source).toBe('rules');
    expect(result.reason).toContain('2 steps, not 1');
  });

  it('makes no case for a scenario with nothing to check, and says why', async () => {
    const story = [
      'Feature: Pay',
      '',
      '  Scenario: Pay by card',
      '    Given I am on checkout',
      '    When I pay by card',
      '',
      '  Scenario: Pay by voucher',
      '    Given I am on checkout',
      '    When I pay by voucher',
      '    Then the order is placed',
    ].join('\n');
    const result = await storyTestCases(story);
    expect(result.cases.map((c) => c.id)).toEqual(['pay-ac2']);
    expect(result.skipped).toEqual([
      { conditionId: 'AC1', reason: 'no outcome to check yet: see its question' },
    ]);
  });
});
