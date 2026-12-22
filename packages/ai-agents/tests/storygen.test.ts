// Unit tests for the story generator, which writes a bug as a scenario the story parser can read
// back.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryRunLog } from '../src/log';
import { parseStory } from '../src/story/parse';
import {
  asStepText,
  readBackProblems,
  renderDraftStory,
  storyCriteria,
  storyFromBug,
  storyFromGap,
  wordStory,
  storyWordingProblems,
} from '../src/storygen/agent';
import { scriptedModel } from './mock';

const bug = {
  title: 'Cart badge keeps the old count after removing an item',
  steps: ['Log in as the standard user', 'Add the backpack to the cart', 'Remove the backpack from the cart'],
  expected: 'The cart badge is gone.',
  actual: 'The cart badge still shows 1.',
  test: { file: 'tests/journeys/cart.spec.ts', title: 'removing the last item clears the badge' },
};

const feature = fs.readFileSync(
  path.resolve(__dirname, '../../../docs/examples/sort-products.feature'),
  'utf8',
);

describe('story generator', () => {
  it('writes a bug as one scenario the story parser reads back', () => {
    const story = storyFromBug(bug);
    const md = renderDraftStory(story);
    expect(md).toContain('Scenario: Cart badge keeps the old count after removing an item');
    expect(md).toContain('  Given I log in as the standard user');
    expect(md).toContain('  When I remove the backpack from the cart');
    expect(md).toContain('  Then the cart badge is gone');
    expect(md).toContain('What happens now: The cart badge still shows 1.');
    const parsed = parseStory(md);
    expect(parsed.story.title).toBe(story.title);
    expect(parsed.story.asA).toBe('user');
    expect(parsed.conditions).toHaveLength(1);
    expect(parsed.conditions[0]).toMatchObject({
      kind: 'given-when-then',
      given: ['I log in as the standard user', 'I add the backpack to the cart'],
      when: ['I remove the backpack from the cart'],
      outcome: ['the cart badge is gone'],
    });
    expect(readBackProblems(story)).toEqual([]);
  });

  it('keeps a step that is not an instruction as written', () => {
    expect(asStepText('The user opens the products page.')).toBe('the user opens the products page');
    expect(asStepText('When open the cart')).toBe('I open the cart');
  });

  it('masks personal data from the bug', () => {
    const story = storyFromBug({ ...bug, steps: ['Log in as jane.doe@example.com', 'Open the cart'] });
    expect(renderDraftStory(story)).not.toContain('jane.doe@example.com');
  });

  it('writes a gap as the conditions nothing checks, as written', () => {
    const story = storyFromGap(parseStory(feature), ['ac2']);
    expect(story.title).toBe('Automated checks for Sort products by price: AC2');
    expect(storyCriteria(story)).toEqual([
      [
        'Scenario: AC2: Sort by price, high to low',
        '  Given I am logged in on the products page',
        '  When I sort the products by price, high to low',
        '  Then the prices are shown from highest to lowest',
      ].join('\n'),
    ]);
    const back = parseStory(renderDraftStory(story));
    expect(back.conditions.map((c) => c.outcome)).toEqual([['the prices are shown from highest to lowest']]);
  });

  it('turns a rule into a Then step and keeps open questions as notes', () => {
    const parsed = parseStory(
      '# Login\n\n## Acceptance criteria\n\n- The password must be at least 8 characters\n- The page should load fast',
    );
    const story = storyFromGap(parsed, ['AC1', 'AC2']);
    expect(story.scenarios[0]!.outcome).toEqual(['the password must be at least 8 characters']);
    expect(story.notes.some((n) => n.startsWith('Open question on AC2'))).toBe(true);
    expect(readBackProblems(story)).toEqual([]);
  });

  it('refuses a condition the story does not have', () => {
    expect(() => storyFromGap(parseStory(feature), ['AC9'])).toThrow(
      /has no AC9; its conditions are AC1, AC2/,
    );
    expect(() => storyFromGap(parseStory(feature), [])).toThrow(/at least one condition/);
  });

  it('uses the model only for the wording, and keeps the criteria', async () => {
    const story = storyFromBug(bug);
    const log = new MemoryRunLog();
    const worded = await wordStory(story, JSON.stringify(bug), {
      model: {
        label: 'scripted',
        model: scriptedModel([
          {
            answer: {
              title: 'Clear the cart badge when the cart is empty',
              asA: 'shopper',
              iWant: 'the cart badge to go away when I remove the last item',
              soThat: 'the badge matches what is in my cart',
            },
          },
        ]).model,
      },
      log,
    });
    expect(worded.source).toBe('model');
    expect(worded.title).toBe('Clear the cart badge when the cart is empty');
    expect(worded.scenarios).toEqual(story.scenarios);
    expect(log.records[0]!.prompt).toBe('storygen@1');
    expect(parseStory(renderDraftStory(worded)).story.asA).toBe('shopper');
  });

  it("keeps the rules' wording when the model's adds a number or Gherkin words", async () => {
    const story = storyFromBug(bug);
    const answer = {
      title: 'Clear the cart badge within 2 seconds',
      asA: 'shopper',
      iWant: 'when I remove the item then the badge goes',
      soThat: 'the badge matches my cart',
    };
    expect(storyWordingProblems(answer, JSON.stringify(bug))).toEqual([
      'title: numbers not in the input (2)',
      'iWant starts like a Gherkin step',
    ]);
    const kept = await wordStory(story, JSON.stringify(bug), {
      model: { label: 'scripted', model: scriptedModel([{ answer }]).model },
    });
    expect(kept.source).toBe('rules');
    expect(kept.title).toBe(story.title);
    expect(kept.reason).toMatch(/^model wording rejected/);
  });

  it('says why when no model is on', async () => {
    const kept = await wordStory(storyFromBug(bug), '');
    expect(kept).toMatchObject({ source: 'rules', reason: 'no model configured' });
  });
});
