// The orchestrate command's parts that run without a browser or a model (Phase 11, Sprint A3): the
// generate step's writer, the heal step's proposer, the --approve list and the closing summary.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type ConditionsPlan,
  MemoryCheckpointStore,
  orchestrate,
  parseStory,
  planFromConditions,
  type HealingReview,
  type RunTriage,
} from '@aiqa/ai-agents';
import type { HealEvent } from '@aiqa/self-healing-engine';
import { formatOrchestration, healProposer, preApproved, specGenerator, specSlug } from '../src';

const STORY = [
  'As a shopper I want to sort products so that I find the cheapest quickly.',
  '',
  'Acceptance criteria:',
  '- Given the products page when I sort by price, low to high then the prices go up',
  '- Given the products page when I sort by name, Z to A then the names go down',
].join('\n');
const plan: ConditionsPlan = planFromConditions(parseStory(STORY));

/** A Playwright package folder with the example files the generator shows the model. */
function framework(): { root: string; framework: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-orch-cli-'));
  const fw = path.join(root, 'packages', 'playwright-framework');
  fs.mkdirSync(path.join(fw, 'tests', 'generated'), { recursive: true });
  fs.writeFileSync(path.join(fw, 'tests', 'seed.spec.ts'), '// seed');
  return { root, framework: fw };
}

describe('specGenerator', () => {
  it('keeps the specs that pass and moves the ones that fail out of the suite', async () => {
    const { root, framework: fw } = framework();
    const rejectedDir = path.join(root, 'rejected');
    const generate = specGenerator({
      framework: fw,
      root,
      url: 'https://www.saucedemo.com/inventory.html',
      examples: ['tests/seed.spec.ts'],
      check: () => async () => ({ ok: true }),
      model: { label: 'scripted', model: {} as never },
      rejectedDir,
      // The first scenario passes its checks; the second does not, and its file had been written.
      generate: async (input) => {
        fs.writeFileSync(path.join(fw, input.file), 'test code');
        return input.scenario.title.includes('name')
          ? { status: 'failed', attempts: 2, code: 'bad spec', errors: 'lint: no-unused-vars\nrun 1 failed' }
          : { status: 'passed', attempts: 1, code: 'good spec' };
      },
    });
    const out = await generate(plan);
    const kept =
      'packages/playwright-framework/tests/generated/given-the-products-page-when-i-sort-by-price-low-t.spec.ts';
    expect(out.specs).toEqual([
      { path: kept, tests: [{ title: plan.plan.scenarios[0]!.title, conditionIds: ['AC1'] }] },
    ]);
    expect(fs.existsSync(path.join(root, kept))).toBe(true);
    expect(out.rejected).toEqual([
      { scenario: plan.plan.scenarios[1]!.title, errors: ['lint: no-unused-vars', 'run 1 failed'] },
    ]);
    expect(fs.readdirSync(path.join(fw, 'tests', 'generated'))).toHaveLength(1);
    expect(fs.readdirSync(rejectedDir)).toHaveLength(1);
  });

  it('writes nothing without a model, and says so', async () => {
    const { root, framework: fw } = framework();
    const generate = specGenerator({
      framework: fw,
      root,
      url: 'https://www.saucedemo.com/',
      examples: [],
      check: () => async () => ({ ok: true }),
      model: { label: 'off' },
      rejectedDir: path.join(root, 'rejected'),
    });
    expect(await generate(plan)).toEqual({
      specs: [],
      rejected: [],
      reason: 'no model is set, so no spec was written',
    });
  });
});

describe('healProposer', () => {
  const event = (createdAt: string): HealEvent => ({
    locatorKey: 'inventory.sort',
    testId: 't1',
    failedSelector: '.sort',
    strategy: 'role',
    score: 0.9,
    outcome: 'healed',
    createdAt,
  });
  const failure = {
    runId: 'r1',
    test: { title: 't', file: 'a.spec.ts' },
    error: 'e',
    attempts: 1,
    passedOnRetry: 0,
    evidence: {},
  } satisfies RunTriage;

  it('reviews only the heals recorded since the run started', async () => {
    const seen: HealEvent[][] = [];
    const propose = healProposer({
      since: '2026-12-14T10:00:00.000Z',
      events: () => [event('2026-12-13T09:00:00.000Z'), event('2026-12-14T10:05:00.000Z')],
      review: async (events) => {
        seen.push(events);
        return [
          { locatorKey: 'inventory.sort', status: 'proposed', source: 'rules' } satisfies HealingReview,
        ];
      },
    });
    expect(await propose([failure])).toHaveLength(1);
    expect(seen[0]?.map((e) => e.createdAt)).toEqual(['2026-12-14T10:05:00.000Z']);
    expect(await propose([])).toEqual([]);
  });
});

describe('preApproved', () => {
  it('takes generate, execute and bug only', () => {
    expect([...preApproved(['execute', 'generate', 'bug'])]).toEqual(['execute', 'generate', 'bug']);
    expect(preApproved(undefined).size).toBe(0);
    expect(() => preApproved(['release'])).toThrow('--approve takes generate, execute and bug only');
  });
});

describe('formatOrchestration', () => {
  it('prints a line per step with what it found, the files and the run page', async () => {
    const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-orch-fmt-'));
    const state = await orchestrate(
      { id: 'fmt', story: { story: STORY, writesSpecs: false } },
      { runsDir, store: new MemoryCheckpointStore(), approve: async () => true, deps: {} },
    );
    const text = formatOrchestration(state, '.aiqa/runs/fmt', 'http://localhost:3200/workflows/fmt');
    expect(text).toContain('  ok      plan        2 scenarios, 0 conditions not covered.');
    expect(text).toContain('  ok      execute     Nothing ran: no spec tests this story yet.');
    expect(text).toContain('Run page: http://localhost:3200/workflows/fmt');
    expect(text).toContain('Status: done');
  });
});

describe('specSlug', () => {
  it('makes a short file name from a title', () => {
    expect(specSlug('Sort by price, low to high')).toBe('sort-by-price-low-to-high');
    expect(specSlug('!!!')).toBe('scenario');
  });
});
