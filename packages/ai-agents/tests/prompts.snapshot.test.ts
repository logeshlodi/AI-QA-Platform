// Snapshot tests (the platform's own test pyramid, docs/testing-pyramid.md): every prompt a model is
// given is kept as a file under __snapshots__/prompts/. A change to a prompt shows up as a readable
// diff in review, and must be accepted on purpose (`pnpm test:unit -u`), never slip in.
import { prompts } from '@aiqa/ai-engine';
import { describe, expect, it } from 'vitest';
import {
  A11Y_SYSTEM,
  API_SYSTEM,
  AUTOMATE_HINT,
  BUG_SYSTEM,
  DATA_SYSTEM,
  EXECUTION_SYSTEM,
  EXPLORE_SYSTEM,
  FLAKY_SYSTEM,
  GENERATOR_SYSTEM,
  HEALING_SYSTEM,
  JUDGE_SYSTEM,
  judgePrompt,
  PLANNER_SYSTEM,
  RELEASE_SYSTEM,
  REPORTER_SYSTEM,
  REQUIREMENT_SYSTEM,
  RETRIEVE_HINT,
  REVIEW_SYSTEM,
  SELECTION_SYSTEM,
  TRIAGE_SYSTEM,
  USABILITY_SYSTEM,
} from '../src';

const SYSTEM_PROMPTS = {
  a11y: A11Y_SYSTEM,
  api: API_SYSTEM,
  // Appended to the generator's prompt when the scenario is a written test case (aiqa automate).
  automate: AUTOMATE_HINT,
  bug: BUG_SYSTEM,
  data: DATA_SYSTEM,
  execution: EXECUTION_SYSTEM,
  explore: EXPLORE_SYSTEM,
  flaky: FLAKY_SYSTEM,
  generator: GENERATOR_SYSTEM,
  healing: HEALING_SYSTEM,
  judge: JUDGE_SYSTEM,
  planner: PLANNER_SYSTEM,
  release: RELEASE_SYSTEM,
  reporter: REPORTER_SYSTEM,
  requirement: REQUIREMENT_SYSTEM,
  // Appended to the triage, generator, planner and healing prompts when the retrieve tool is offered.
  retrieve: RETRIEVE_HINT,
  review: REVIEW_SYSTEM,
  selection: SELECTION_SYSTEM,
  triage: TRIAGE_SYSTEM,
  usability: USABILITY_SYSTEM,
};

describe('prompts given to models', () => {
  for (const [agent, system] of Object.entries(SYSTEM_PROMPTS))
    it(`${agent} system prompt`, async () => {
      await expect(system).toMatchFileSnapshot(`__snapshots__/prompts/${agent}.system.txt`);
    });

  it('the judge prompt, filled in', async () => {
    const filled = judgePrompt('Summarise run 42 for a team lead', '**Verdict: red.** 2 of 208 failed.', [
      { id: 'verdict-first', question: 'Does the first line say pass or fail?' },
    ]);
    await expect(filled).toMatchFileSnapshot('__snapshots__/prompts/judge.filled.txt');
  });

  it('the AI engine prompts (healing tie-breaker, failure analysis, bug report, locator, data), filled in', async () => {
    const samples: Record<keyof typeof prompts, string> = {
      pickElement: prompts.pickElement.user('button "Pay now" near "Total $29.98"', [
        'button "Pay"',
        'link "Help"',
      ]),
      failure: prompts.failure.user(
        'locator.click: Timeout 5000ms exceeded.',
        ['TypeError: x is undefined'],
        ['POST /api/cart 500'],
      ),
      bugReport: prompts.bugReport.user(
        'the cart total updates',
        ['add two items', 'open the cart'],
        'Expected $29.98',
      ),
      generateLocator: prompts.generateLocator.user('the checkout button', [
        'button "Checkout"',
        'link "Cart"',
      ]),
      generateData: prompts.generateData.user('a customer with an empty name', '{"type":"object"}'),
    };
    const text = (Object.keys(prompts) as (keyof typeof prompts)[])
      .map(
        (name) =>
          `=== ${name}.system ===\n${prompts[name].system}\n\n=== ${name}.user (sample) ===\n${samples[name]}\n`,
      )
      .join('\n');
    await expect(text).toMatchFileSnapshot('__snapshots__/prompts/ai-engine.txt');
  });
});
