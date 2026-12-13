// Hand-off contracts (Phase 11, Sprint A0): what one agent may pass to the next. Each contract
// accepts a valid hand-off and refuses each invalid one, the way contracts.test.ts checks what a
// model may answer.
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  checkHandoff,
  type Handoff,
  HANDOFF_CONTRACTS,
  NEXT_FOR_LABEL,
  parseStory,
  TRIAGE_LABELS,
} from '../src';

const plan = {
  title: 'Cart badge',
  overview: 'The cart badge counts what is in the cart.',
  scenarios: [
    { title: 'Add one item', steps: ['Add the backpack'], expected: ['The badge shows 1'] },
    { title: 'Remove it again', steps: ['Remove the backpack'], expected: ['The badge is gone'] },
  ],
};
const story = parseStory(`# Cart badge
- Given a signed-in shopper, when they add the backpack, then the badge shows 1
- Removing the last item should hide the badge`);

const cases: Record<Handoff, { valid: unknown; invalid: unknown[] }> = {
  'story-conditions': {
    valid: story,
    invalid: [
      { ...story, conditions: [...story.conditions, story.conditions[0]] },
      { ...story, conditions: [{ ...story.conditions[0], id: 'C1' }] },
      { ...story, gaps: [{ kind: 'vague', conditionId: 'AC9', detail: 'x', question: 'y' }] },
      { ...story, gaps: [{ kind: 'unclear', detail: 'x', question: 'y' }] },
      {
        ...story,
        conditions: [
          { ...story.conditions[0], limits: [{ op: 'range', value: 1, text: 'from 1', boundaries: [] }] },
        ],
      },
    ],
  },
  'conditions-plan': {
    valid: {
      story: 'Cart badge',
      plan,
      coverage: [{ conditionId: 'AC1', scenarios: [0] }],
      uncovered: [{ conditionId: 'AC2', why: 'Waiting on an answer about hiding the badge.' }],
    },
    invalid: [
      { story: 'Cart badge', plan, coverage: [{ conditionId: 'AC1', scenarios: [2] }], uncovered: [] },
      {
        story: 'Cart badge',
        plan,
        coverage: [{ conditionId: 'AC1', scenarios: [0] }],
        uncovered: [{ conditionId: 'AC1', why: 'both' }],
      },
      { story: 'Cart badge', plan: { ...plan, scenarios: [] }, coverage: [], uncovered: [] },
    ],
  },
  'plan-spec': {
    valid: {
      path: 'tests/generated/cart-badge.spec.ts',
      code: "import { expect, test } from '../../src/fixtures';\ntest('adds one', async () => {});",
      tests: [{ title: 'adds one', conditionIds: ['AC1'] }],
      approved: false,
    },
    invalid: [
      {
        path: '../outside.spec.ts',
        code: 'x'.repeat(40),
        tests: [{ title: 't', conditionIds: [] }],
        approved: false,
      },
      {
        path: '/abs/a.spec.ts',
        code: 'x'.repeat(40),
        tests: [{ title: 't', conditionIds: [] }],
        approved: false,
      },
      {
        path: 'tests/a.ts',
        code: 'x'.repeat(40),
        tests: [{ title: 't', conditionIds: [] }],
        approved: false,
      },
      { path: 'tests/a.spec.ts', code: 'x'.repeat(40), tests: [], approved: false },
    ],
  },
  'run-triage': {
    valid: {
      runId: 'ci-1234',
      test: { title: 'cart badge shows 1', file: 'tests/cart.spec.ts', project: 'chromium' },
      error: 'expect(locator).toHaveText(expected) failed',
      attempts: 3,
      passedOnRetry: 0,
      evidence: { trace: 'data/trace.zip' },
    },
    invalid: [
      { runId: 'ci-1', test: { title: 't', file: 'f' }, error: '', attempts: 1, passedOnRetry: 0 },
      { runId: 'ci-1', test: { title: 't', file: 'f' }, error: 'boom', attempts: 0, passedOnRetry: 0 },
      { runId: 'ci-1', test: { file: 'f' }, error: 'boom', attempts: 1, passedOnRetry: 0 },
    ],
  },
  'triage-next': {
    valid: {
      next: 'heal',
      label: 'test',
      reason: 'The button lost its test id.',
      evidence: [],
      locator: '#add',
    },
    invalid: [
      { next: 'heal', label: 'product', reason: 'A product bug cannot be healed away.', evidence: [] },
      { next: 'bug', label: 'flaky', reason: 'Flaky goes to a rerun.', evidence: [] },
      { next: 'file-ticket', label: 'product', reason: 'Not a step.', evidence: [] },
    ],
  },
  'gates-release': {
    valid: {
      release: '2026.12.13',
      gates: [
        { name: 'UI specs', status: 'pass' },
        {
          name: 'RAG recall@5',
          status: 'open',
          detail: 'Measured on the laptop with Ollama',
          owner: 'Logesh',
        },
      ],
    },
    invalid: [
      { release: '2026.12.13', gates: [] },
      { release: '2026.12.13', gates: [{ name: 'API specs', status: 'fail' }] },
      { release: '2026.12.13', gates: [{ name: 'API specs', status: 'skipped', detail: 'x' }] },
    ],
  },
};

describe('hand-off contracts', () => {
  for (const [name, schema] of Object.entries(HANDOFF_CONTRACTS) as [Handoff, z.ZodType][]) {
    describe(name, () => {
      it('accepts a valid hand-off', () => {
        expect(schema.safeParse(cases[name].valid).error?.issues).toBeUndefined();
      });

      it('refuses each invalid hand-off', () => {
        for (const bad of cases[name].invalid)
          expect(schema.safeParse(bad).success, JSON.stringify(bad).slice(0, 100)).toBe(false);
      });
    });
  }

  it('checkHandoff names every problem', () => {
    expect(() =>
      checkHandoff('gates-release', { release: 'r', gates: [{ name: 'API', status: 'fail' }] }),
    ).toThrow(/gates-release hand-off was refused:\n- \(top\): a gate that failed or is open says why/);
  });

  it('every triage label leads to exactly one next step, which the contract accepts', () => {
    for (const label of TRIAGE_LABELS) {
      const next = NEXT_FOR_LABEL[label];
      expect(
        HANDOFF_CONTRACTS['triage-next'].safeParse({ next, label, reason: 'r', evidence: [] }).success,
      ).toBe(true);
      for (const other of TRIAGE_LABELS.filter((l) => l !== label))
        expect(
          HANDOFF_CONTRACTS['triage-next'].safeParse({ next, label: other, reason: 'r', evidence: [] })
            .success,
        ).toBe(false);
    }
  });
});
