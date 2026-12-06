// Pins the arithmetic of scoreElement and formatHealReport. Mutation testing showed the broader tests
// could not tell a weight, a comparison or a report line from a wrong one (53 % and 27 % of mutants
// killed); each test here fixes one signal so a changed weight or a dropped line fails it.
import { describe, expect, it } from 'vitest';
import { formatHealReport, scoreElement, WEIGHTS, type Candidate, type HealDecision } from '../src';
import { element, fingerprint } from './helpers';

/** An element that carries only the signals given: every other field is empty. */
const only = (over: Parameters<typeof element>[0]) =>
  element({ tag: '', role: '', ancestorPath: '', cssPath: '', ...over });

describe('scoreElement: each signal on its own', () => {
  it('test id: 1 when equal, 0 when different', () => {
    expect(scoreElement(only({ testId: 'pay' }), only({ testId: 'pay' }))).toBe(1);
    expect(scoreElement(only({ testId: 'pay' }), only({ testId: 'paid' }))).toBe(0);
  });

  it('role: 1 when equal, 0 when different', () => {
    expect(scoreElement(only({ role: 'button' }), only({ role: 'button' }))).toBe(1);
    expect(scoreElement(only({ role: 'button' }), only({ role: 'link' }))).toBe(0);
  });

  it('tag: 1 when equal, 0 when different', () => {
    expect(scoreElement(only({ tag: 'a' }), only({ tag: 'a' }))).toBe(1);
    expect(scoreElement(only({ tag: 'a' }), only({ tag: 'span' }))).toBe(0);
  });

  it('accessible name and text use text similarity', () => {
    expect(scoreElement(only({ accessibleName: 'Pay now' }), only({ accessibleName: 'Pay now' }))).toBe(1);
    expect(
      scoreElement(only({ accessibleName: 'Pay now' }), only({ accessibleName: 'Log out' })),
    ).toBeLessThan(0.3);
    expect(scoreElement(only({ text: 'Pay now' }), only({ text: 'Pay now' }))).toBe(1);
    expect(scoreElement(only({ text: 'Pay now' }), only({ text: 'Log out' }))).toBeLessThan(0.3);
  });

  it('attributes: classes are compared one by one, the id is ignored, empty values are skipped', () => {
    const stored = only({ attributes: { class: 'btn  primary', type: 'submit', id: 'x1', title: '' } });
    expect(
      scoreElement(stored, only({ attributes: { class: 'primary btn', type: 'submit', id: 'x2' } })),
    ).toBe(1);
    // 3 tokens stored (class:btn, class:primary, type:submit); 2 shared of 3 → 2/3
    expect(scoreElement(stored, only({ attributes: { class: 'btn', type: 'submit' } }))).toBeCloseTo(2 / 3);
    expect(scoreElement(stored, only({ attributes: { class: 'other' } }))).toBe(0);
    // Only class is a list: any other attribute compares as one whole value.
    expect(
      scoreElement(only({ attributes: { title: 'Pay now' } }), only({ attributes: { title: 'now Pay' } })),
    ).toBe(0);
    // An id alone is no evidence at all.
    expect(scoreElement(only({ attributes: { id: 'x1' } }), only({ attributes: { id: 'x1' } }))).toBe(0);
  });

  it('ancestor path matches position by position from the element upwards', () => {
    const stored = only({ ancestorPath: 'body>main>form>button' });
    expect(scoreElement(stored, only({ ancestorPath: 'body>main>form>button' }))).toBe(1);
    // One more wrapper above: all four still line up from the element upwards, out of five → 4/5.
    expect(scoreElement(stored, only({ ancestorPath: 'html>body>main>form>button' }))).toBeCloseTo(4 / 5);
    expect(scoreElement(stored, only({ ancestorPath: 'div>main>form>button' }))).toBeCloseTo(3 / 4);
    expect(scoreElement(stored, only({ ancestorPath: 'form>button' }))).toBeCloseTo(2 / 4);
  });

  it('no signal in the fingerprint scores 0, not NaN', () => {
    expect(scoreElement(only({}), only({ testId: 'x', role: 'button' }))).toBe(0);
  });
});

describe('scoreElement: the weights', () => {
  it('are the documented ones and sum above 1, each signal weighed against the others present', () => {
    expect(WEIGHTS).toEqual({
      testId: 0.45,
      accessibleName: 0.2,
      text: 0.15,
      attributes: 0.12,
      role: 0.1,
      ancestorPath: 0.08,
      tag: 0.05,
    });
  });

  it('a different test id with every other signal equal leaves exactly the other signals’ share', () => {
    const stored = only({ testId: 'pay', role: 'button', tag: 'button' });
    const live = only({ testId: 'other', role: 'button', tag: 'button' });
    const total = WEIGHTS.testId + WEIGHTS.role + WEIGHTS.tag;
    expect(scoreElement(stored, live)).toBeCloseTo((WEIGHTS.role + WEIGHTS.tag) / total, 10);
  });

  it('each signal counts with its own weight', () => {
    const all = only({
      testId: 't',
      accessibleName: 'Name',
      text: 'Text',
      attributes: { type: 'submit' },
      role: 'button',
      ancestorPath: 'body>button',
      tag: 'button',
    });
    const total = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
    const miss = (field: keyof typeof WEIGHTS, change: Parameters<typeof element>[0]) =>
      expect(scoreElement(all, { ...all, ...change })).toBeCloseTo((total - WEIGHTS[field]) / total, 10);
    miss('testId', { testId: 'u' });
    miss('accessibleName', { accessibleName: 'zzzz' });
    miss('text', { text: 'qqqq' });
    miss('attributes', { attributes: { type: 'reset' } });
    miss('role', { role: 'link' });
    miss('ancestorPath', { ancestorPath: 'x>y' });
    miss('tag', { tag: 'a' });
  });
});

describe('formatHealReport', () => {
  const fp = fingerprint({
    locatorKey: 'CartPage.checkout',
    selector: "locator('#checkout')",
    pageUrl: 'https://shop.test/cart',
  });
  const candidate = (score: number, strategy: string, suggestion: string): Candidate => ({
    element: element(),
    score,
    strategy,
    suggestion,
  });

  it('a heal: heading, facts, the suggested diff and every candidate ranked', () => {
    const ranked = [
      candidate(0.934, 'role-and-name', "page.getByRole('button', { name: 'Checkout' })"),
      candidate(0.5, 'text', "page.getByText('Checkout')"),
    ];
    const decision: HealDecision = {
      outcome: 'healed',
      candidate: ranked[0],
      reason: 'one clear winner',
      ranked,
    };
    expect(formatHealReport(fp, decision)).toBe(
      [
        '# Self-healing: HEALED',
        '',
        '- Locator key: `CartPage.checkout`',
        "- Broken locator: `locator('#checkout')`",
        '- Page: https://shop.test/cart',
        '- Decision: one clear winner',
        '',
        '## Suggested fix',
        '',
        '```diff',
        "- locator('#checkout')",
        "+ page.getByRole('button', { name: 'Checkout' })",
        '```',
        '',
        '## Candidates considered',
        '',
        '| # | Score | Strategy | Locator |',
        '| --- | --- | --- | --- |',
        "| 1 | 0.93 | role-and-name | `page.getByRole('button', { name: 'Checkout' })` |",
        "| 2 | 0.50 | text | `page.getByText('Checkout')` |",
      ].join('\n'),
    );
  });

  it('a refusal with no candidates: no suggested fix, and a "none" row', () => {
    const decision: HealDecision = { outcome: 'refused', reason: 'nothing resembles it', ranked: [] };
    const text = formatHealReport(fp, decision);
    expect(text.startsWith('# Self-healing: REFUSED\n')).toBe(true);
    expect(text).not.toContain('Suggested fix');
    expect(text.endsWith('| --- | --- | --- | --- |\n| - | - | - | none |')).toBe(true);
  });
});
