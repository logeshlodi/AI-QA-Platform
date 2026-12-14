// The story parser (Phase 11, Sprint A0): rules only, so the same story always gives the same
// conditions, gaps and questions, and every result passes the story → conditions hand-off.
import { describe, expect, it } from 'vitest';
import { HANDOFF_CONTRACTS, MAX_STORY, parseStory, readLimits } from '../src';

const GHERKIN = `@cart
Feature: Cart badge
  As a shopper, I want to see how many items are in my cart, so that I know what I am buying.

  Background:
    Given I am signed in as standard_user

  Scenario: Adding an item
    When I add the backpack to the cart
    And I open the inventory again
    Then the cart badge shows 1
    But the checkout button stays enabled

  Scenario Outline: A quantity limit
    When I set the quantity to <qty>
    Then I see "<message>"
    Examples:
      | qty | message           |
      | 10  | ok                |
      | 11  | at most 10 items  |

  Scenario: Removing
    When I remove the backpack
`;

const MARKDOWN = `# Checkout total
As a buyer I want to see my total before paying.

## Acceptance criteria
- [ ] The total should include tax.
- [x] Given a cart with 2 items, when I remove one, then the badge shows 1
- The promo code field accepts between 4 and 12 characters
- The page should load fast
- Shipping is free for members and/or above 50 EUR
- Gift wrap: TBD

## Notes
- Not a criterion: design is in Figma.
`;

const TEXT = `Password reset. As a user I need to reset my password so that I can sign in again.
A user must be able to ask for a reset link. The link must expire within 30 minutes.
An expired link should show an error.`;

describe('parseStory', () => {
  it('reads Gherkin: one condition per scenario, Background in front, And and But under their step', () => {
    const r = parseStory(GHERKIN);
    expect(r.story).toEqual({
      title: 'Cart badge',
      format: 'gherkin',
      asA: 'shopper',
      iWant: 'see how many items are in my cart',
      soThat: 'I know what I am buying',
    });
    expect(r.conditions.map((c) => [c.id, c.kind])).toEqual([
      ['AC1', 'given-when-then'],
      ['AC2', 'given-when-then'],
      ['AC3', 'given-when-then'],
    ]);
    expect(r.conditions[0]).toMatchObject({
      given: ['I am signed in as standard_user'],
      when: ['I add the backpack to the cart', 'I open the inventory again'],
      outcome: ['the cart badge shows 1', 'the checkout button stays enabled'],
    });
    expect(r.conditions[1]!.examples).toBe(2);
    expect(r.gaps.map((g) => [g.kind, g.conditionId])).toEqual([
      ['no-outcome', 'AC3'],
      ['no-negative-path', undefined],
    ]);
  });

  it('reads Markdown: only the items under Acceptance criteria, ticked or not', () => {
    const r = parseStory(MARKDOWN);
    expect(r.story).toMatchObject({ title: 'Checkout total', format: 'markdown', asA: 'buyer' });
    expect(r.conditions.map((c) => c.text)).toEqual([
      'The total should include tax.',
      'Given a cart with 2 items, when I remove one, then the badge shows 1',
      'The promo code field accepts between 4 and 12 characters',
      'The page should load fast',
      'Shipping is free for members and/or above 50 EUR',
      'Gift wrap: TBD',
    ]);
    expect(r.conditions[1]).toMatchObject({
      kind: 'given-when-then',
      given: ['a cart with 2 items'],
      when: ['I remove one'],
      outcome: ['the badge shows 1'],
    });
    expect(r.conditions[5]!.kind).toBe('note');
  });

  it('turns what a test cannot check into gaps, each with one question', () => {
    const r = parseStory(MARKDOWN);
    expect(r.gaps.map((g) => [g.kind, g.conditionId ?? '-'])).toEqual([
      ['no-value', '-'],
      ['over-limit', 'AC3'],
      ['vague', 'AC4'],
      ['ambiguous', 'AC5'],
      ['over-limit', 'AC5'],
      ['open-item', 'AC6'],
      ['no-negative-path', '-'],
    ]);
    expect(r.questions).toContain('In AC4, what counts as "fast"? A number or an exact result would do.');
    expect(r.questions).toContain(
      'In AC3, what should happen when someone goes below 4 or above 12 characters?',
    );
    expect(r.questions).toHaveLength(r.gaps.length);
  });

  it('stops the "so that" at the first scenario when the line has no full stop', () => {
    const r = parseStory(
      'Feature: Sort products\n  As a shopper\n  I want to sort the products\n  So that I find what I need quickly\n\n  Scenario: By price\n    When I sort by price\n    Then the prices go up',
    );
    expect(r.story.soThat).toBe('I find what I need quickly');
    expect(r.conditions).toHaveLength(1);
  });

  it('reads plain text: sentences with must and should, and the story line', () => {
    const r = parseStory(TEXT);
    expect(r.story).toMatchObject({
      title: 'Password reset',
      format: 'text',
      asA: 'user',
      iWant: 'reset my password',
      soThat: 'I can sign in again',
    });
    expect(r.conditions.map((c) => c.text)).toEqual([
      'A user must be able to ask for a reset link.',
      'The link must expire within 30 minutes.',
      'An expired link should show an error.',
    ]);
    expect(r.conditions[1]!.limits).toEqual([
      { op: 'within', value: 30, unit: 'minutes', text: 'within 30 minutes', boundaries: [29, 30, 31] },
    ]);
    // The error case is there, so no gap asks for one.
    expect(r.gaps).toEqual([]);
  });

  it('asks for criteria when a story has none', () => {
    const r = parseStory('Make the search better');
    expect(r.conditions).toEqual([]);
    expect(r.questions).toEqual(['What must be true for this story to be done?']);
  });

  it('refuses a document too long to be one story, rather than reading it slowly', () => {
    expect(() => parseStory('a'.repeat(MAX_STORY + 1))).toThrow(RangeError);
  });

  it('always returns a valid story → conditions hand-off, and the same answer twice', () => {
    for (const s of [GHERKIN, MARKDOWN, TEXT, 'x', '# Only a title', 'Scenario:\n']) {
      const r = parseStory(s);
      expect(HANDOFF_CONTRACTS['story-conditions'].safeParse(r).success).toBe(true);
      expect(parseStory(s)).toEqual(r);
    }
  });
});

describe('readLimits', () => {
  it('reads each kind of limit, with the values just below, at and just above each end', () => {
    expect(readLimits('at most 5 items, at least 8 characters, between 1 and 99, exactly 3 tries')).toEqual([
      { op: 'max', value: 5, unit: 'items', text: 'at most 5 items', boundaries: [4, 5, 6] },
      { op: 'min', value: 8, unit: 'characters', text: 'at least 8 characters', boundaries: [7, 8, 9] },
      { op: 'range', value: 1, to: 99, text: 'between 1 and 99', boundaries: [0, 1, 2, 98, 99, 100] },
      { op: 'exact', value: 3, unit: 'tries', text: 'exactly 3 tries', boundaries: [2, 3, 4] },
    ]);
  });

  it('steps by a cent for amounts with decimals, and ignores numbers that are not limits', () => {
    expect(readLimits('Order 2 of them; the fee is up to 9.99 EUR')).toEqual([
      { op: 'max', value: 9.99, unit: 'EUR', text: 'up to 9.99 EUR', boundaries: [9.98, 9.99, 10] },
    ]);
  });
});
