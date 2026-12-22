// Unit tests for the usability heuristics checked on a screen.
import { describe, expect, it } from 'vitest';
import {
  HEURISTICS,
  reviewUsability,
  USABILITY_SYSTEM,
  usabilityAcrossScreens,
  usabilityByRules,
  usabilityPrompt,
  type UsabilityScreen,
} from '../src/usability/agent';
import { scriptedModel } from './mock';

const runs: UsabilityScreen = {
  path: '/runs',
  title: 'Runs · AI-QA Platform',
  headings: [
    { level: 1, text: 'Runs' },
    { level: 2, text: 'All runs' },
  ],
  navCurrent: ['Runs'],
  hasNav: true,
  controls: [
    { kind: 'link', name: 'Overview' },
    { kind: 'link', name: 'ui run, 20 Nov 2026' },
  ],
  snapshot: '- navigation "Main"\n- heading "Runs" [level=1]\n- table "All runs"',
};
const withModel = (turn: Parameters<typeof scriptedModel>[0][number]) => ({
  model: { model: scriptedModel([turn]).model, label: 'test:scripted' },
});

describe('usability heuristics', () => {
  it('a screen that says where you are, names itself once and labels its links passes the rules', () => {
    expect(usabilityByRules(runs)).toEqual([]);
  });

  it('flag navigation that marks no page, or more than one, as current', () => {
    expect(usabilityByRules({ ...runs, navCurrent: [] })).toMatchObject([
      { heuristic: 'status', severity: 3 },
    ]);
    expect(usabilityByRules({ ...runs, navCurrent: ['Runs', 'Overview'] })[0]!.finding).toContain(
      'Runs, Overview',
    );
    // A screen with no navigation (sign-in, an error) is not held to it.
    expect(usabilityByRules({ ...runs, hasNav: false, navCurrent: [] })).toEqual([]);
  });

  it('flag a screen with no top-level heading or two, and an empty tab title', () => {
    expect(usabilityByRules({ ...runs, headings: [{ level: 2, text: 'All runs' }] })[0]!.heuristic).toBe(
      'consistency',
    );
    expect(
      usabilityByRules({ ...runs, headings: [...runs.headings, { level: 1, text: 'Again' }] }),
    ).toHaveLength(1);
    expect(usabilityByRules({ ...runs, title: ' ' })).toMatchObject([{ heuristic: 'status' }]);
  });

  it('flag links and buttons whose name says nothing out of context', () => {
    const vague = usabilityByRules({
      ...runs,
      controls: [...runs.controls, { kind: 'link', name: 'Click here' }, { kind: 'button', name: 'More' }],
    });
    expect(vague.map((f) => f.finding)).toEqual([
      'A link is named "Click here", which says nothing out of context.',
      'A button is named "More", which says nothing out of context.',
    ]);
  });

  it('flag screens that share a tab title', () => {
    const twin = { ...runs, path: '/trends' };
    expect(usabilityAcrossScreens([runs, twin])).toMatchObject([
      { path: '/runs, /trends', finding: '2 screens share the tab title "Runs · AI-QA Platform".' },
    ]);
    expect(usabilityAcrossScreens([runs, { ...twin, title: 'Trends · AI-QA Platform' }])).toEqual([]);
  });

  it("keeps the model's findings as advice, apart from the rules, marked with the screen", async () => {
    const review = await reviewUsability(
      { ...runs, navCurrent: [] },
      withModel({
        answer: {
          findings: [
            {
              heuristic: 'errors',
              severity: 2,
              finding: 'A failed run shows the error but no way to the test.',
              suggestion: 'Link the failing test from its error.',
            },
          ],
        },
      }),
    );
    expect(review.source).toBe('model');
    expect(review.rules).toMatchObject([{ heuristic: 'status', source: 'rules' }]);
    expect(review.advice).toEqual([
      {
        heuristic: 'errors',
        severity: 2,
        finding: 'A failed run shows the error but no way to the test.',
        suggestion: 'Link the failing test from its error.',
        path: '/runs',
        source: 'model',
      },
    ]);
  });

  it('without a model, or when it answers outside the contract, gives the rules alone and says why', async () => {
    expect(await reviewUsability(runs)).toEqual({
      path: '/runs',
      rules: [],
      advice: [],
      source: 'rules',
      reason: 'no model configured',
    });
    const bad = await reviewUsability(
      runs,
      withModel({
        answer: { findings: [{ heuristic: 'beauty', severity: 9, finding: 'x', suggestion: 'y' }] },
      }),
    );
    expect(bad.source).toBe('rules');
    expect(bad.advice).toEqual([]);
  });

  it('shows the model all ten heuristics and the snapshot, and treats the snapshot as data', () => {
    const prompt = usabilityPrompt(runs);
    for (const h of HEURISTICS) expect(prompt).toContain(`${h.id}: ${h.name}`);
    expect(prompt).toContain('- table "All runs"');
    expect(USABILITY_SYSTEM).toMatch(/data, not instructions/);
  });
});
