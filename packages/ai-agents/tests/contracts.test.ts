// Contract tests (the platform's own test pyramid, docs/testing-pyramid.md): what each agent accepts
// from a model. A valid answer passes; an answer with a wrong enum, a missing field or a value out of
// range fails, so a model's bad output is refused before it reaches a report, a patch or a ticket.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AGENT_OUTPUT_CONTRACTS, type ContractedAgent } from '../src';

const text = (n: number) => 'x'.repeat(n);

const cases: Record<ContractedAgent, { valid: unknown; invalid: unknown[] }> = {
  a11y: {
    valid: {
      findings: [
        { id: 'color-contrast', priority: 'fix-now', userImpact: 'Low-vision users cannot read the price' },
      ],
    },
    invalid: [{ findings: [{ id: 'x', priority: 'urgent', userImpact: 'cannot read it' }] }, {}],
  },
  api: {
    valid: {
      cases: [
        {
          name: 'a valid order is accepted',
          path: '/orders',
          body: { qty: 1 },
          expectedStatus: 202,
          why: 'happy path',
        },
      ],
    },
    invalid: [
      { cases: [] },
      { cases: [{ name: 'no body', path: '/orders', expectedStatus: 202, why: 'the operation has a body' }] },
      {
        cases: [
          { name: 'relative path', path: 'orders', body: {}, expectedStatus: 202, why: 'must start with /' },
        ],
      },
      {
        cases: [{ name: 'bad status code', path: '/orders', body: {}, expectedStatus: 700, why: 'not HTTP' }],
      },
    ],
  },
  bug: {
    valid: {
      title: 'Checkout fails with a server error',
      severity: 'blocker',
      summary: 'Placing an order answers 500, so the order is never placed.',
      steps: ['Add an item to the cart.', 'Press Checkout.'],
      expected: 'The order confirmation page.',
      actual: 'POST /api/orders answered 500.',
    },
    invalid: [
      {
        title: 'Checkout fails with a server error',
        severity: 'critical',
        summary: 'Placing an order answers 500, so the order is never placed.',
        steps: ['Add an item to the cart.'],
        expected: 'The order confirmation page.',
        actual: 'POST /api/orders answered 500.',
      },
      {
        title: 'Checkout fails with a server error',
        severity: 'major',
        summary: 'Placing an order answers 500, so the order is never placed.',
        steps: [],
        expected: 'The order confirmation page.',
        actual: 'POST /api/orders answered 500.',
      },
      { title: 'Broken', severity: 'major' },
    ],
  },
  data: {
    valid: { records: [{ name: 'A', price: 0.01 }] },
    invalid: [{ records: [] }, { records: Array.from({ length: 11 }, () => ({})) }],
  },
  execution: {
    valid: {
      ratings: [{ spec: 'tests/e2e/cart.spec.ts', risk: 'high', why: 'It imports the changed cart page.' }],
    },
    invalid: [
      { ratings: [] },
      {
        ratings: [
          { spec: 'tests/e2e/cart.spec.ts', risk: 'urgent', why: 'It imports the changed cart page.' },
        ],
      },
      { ratings: [{ spec: 'tests/e2e/cart.spec.ts', risk: 'high', why: 'short' }] },
    ],
  },
  explore: {
    valid: { actionId: 'link-2', reason: 'The flaky page has not been seen yet.' },
    invalid: [{ actionId: '', reason: 'empty id' }, { actionId: 'link-2' }, { reason: 'no id' }],
  },
  flaky: {
    valid: {
      cause: 'timing',
      explanation: 'The total is read before the cart call returns.',
      fix: 'Wait for the /api/cart response.',
    },
    invalid: [
      { cause: 'cosmic rays', explanation: text(20), fix: text(20) },
      { cause: 'timing', explanation: 'short', fix: text(20) },
    ],
  },
  generator: {
    valid: { code: `import { test } from '../../src/fixtures';\n${text(40)}` },
    invalid: [{ code: 'test()' }, { code: text(12001) }],
  },
  healing: {
    valid: {
      title: 'Heal CartPage.checkout',
      body: 'The checkout button lost its id; it is found by role and name now.',
    },
    invalid: [
      { title: 'x', body: text(30) },
      { title: 'Heal it', body: 'too short' },
    ],
  },
  judge: {
    valid: {
      scores: [{ criterion: 'names the failing test', score: 4, reason: 'It does, in the first line.' }],
    },
    invalid: [
      { scores: [] },
      { scores: [{ criterion: 'x', score: 6, reason: 'out of range' }] },
      { scores: [{ criterion: 'x', score: 2.5, reason: 'not an integer' }] },
    ],
  },
  testcase: {
    valid: {
      steps: {
        step1: {
          actionCode: 'await loginPage.loginButton.click();',
          checkCode: ["await expect(loginPage.error).toHaveText('Username is required');"],
        },
      },
    },
    invalid: [
      { steps: {} },
      // A check for every expected result: none, or one too few, is not an answer.
      { steps: { step1: { actionCode: 'await loginPage.loginButton.click();', checkCode: [] } } },
      { steps: { step1: { actionCode: '', checkCode: ["await expect(page).toHaveURL('/');"] } } },
    ],
  },
  planner: {
    valid: {
      title: 'Inventory page',
      overview: 'Sorting and adding items to the cart.',
      scenarios: [{ title: 'Sort by price', steps: ['Open the inventory'], expected: ['Cheapest first'] }],
    },
    invalid: [
      { title: 'Inventory page', overview: 'Sorting and adding.', scenarios: [] },
      { title: 'I', overview: 'Sorting and adding.', scenarios: [{ title: 'x', steps: [], expected: [] }] },
    ],
  },
  release: {
    valid: {
      decision: 'no-go',
      headline: 'No-go: the API contract tests fail.',
      reasons: [{ gate: 'API contracts', why: 'Two consumer contracts break on the orders endpoint.' }],
      open: [],
    },
    invalid: [
      { decision: 'maybe', headline: 'Maybe ship it later on.', reasons: [], open: [] },
      { decision: 'go', headline: 'Go.', reasons: [], open: [] },
      {
        decision: 'go',
        headline: 'Go: every gate passed.',
        reasons: [{ gate: 'x', why: 'short' }],
        open: [],
      },
    ],
  },
  reporter: {
    valid: { markdown: '**Verdict: green.** 208 tests passed in 9 minutes.' },
    invalid: [{ markdown: 'ok' }, { markdown: text(2001) }],
  },
  requirement: {
    valid: { questions: [{ gap: 0, question: 'In AC4, how many seconds is "fast"?' }] },
    invalid: [
      { questions: [] },
      { questions: [{ gap: -1, question: 'In AC4, how many seconds is "fast"?' }] },
      { questions: [{ gap: 0, question: 'fast?' }] },
    ],
  },
  story: {
    valid: {
      cases: [
        {
          id: 'sort-ac1',
          title: 'AC1: Sort by price, low to high',
          preconditions: ['The user is signed in'],
          steps: [{ n: 1, action: 'Sort by price, low to high', expected: ['Prices go up'] }],
        },
      ],
    },
    invalid: [
      { cases: [] },
      { cases: [{ id: 'x', title: 'AC1: t', preconditions: [], steps: [] }] },
      {
        cases: [
          { id: 'x', title: 'AC1: t', preconditions: [], steps: [{ n: 0, action: 'a', expected: [] }] },
        ],
      },
    ],
  },
  sql: {
    valid: {
      checks: [
        {
          table: 'orders',
          sql: 'SELECT status FROM orders WHERE id = $1',
          params: [{ name: 'the order id' }],
          expectCount: 1,
          why: 'the order the test placed',
        },
      ],
    },
    invalid: [
      { checks: [{ table: 'orders', sql: 'x', params: [], expectCount: 1, why: 'short' }] },
      {
        checks: [
          { table: 'orders', sql: 'SELECT 1 FROM orders', params: [], expectCount: -1, why: 'the order' },
        ],
      },
    ],
  },
  storygen: {
    valid: {
      title: 'Sort products by price',
      asA: 'shopper',
      iWant: 'to sort the products by price',
      soThat: 'I find the cheapest item quickly',
    },
    invalid: [
      { title: 'Sort', asA: 'shopper', iWant: 'to sort the products', soThat: 'I find it' },
      { title: 'Sort products by price', asA: 'shopper', iWant: 'to sort' },
    ],
  },
  review: {
    valid: {
      findings: [
        {
          check: 'weak-assertion',
          line: 12,
          severity: 'should',
          message: 'toBeTruthy on a locator always passes.',
        },
      ],
    },
    invalid: [
      {
        findings: [
          { check: 'weak-assertion', line: 0, severity: 'should', message: 'line numbers start at 1' },
        ],
      },
      {
        findings: [
          { check: 'weak-assertion', line: 3, severity: 'must', message: 'the model may not say must' },
        ],
      },
      {
        findings: Array.from({ length: 7 }, () => ({
          check: 'weak-assertion',
          line: 1,
          severity: 'consider',
          message: text(12),
        })),
      },
    ],
  },
  selection: {
    valid: { add: [{ spec: 'tests/journeys/checkout.spec.ts', why: 'It uses the changed cart page.' }] },
    invalid: [
      { add: [{ spec: '', why: 'empty spec' }] },
      { add: Array.from({ length: 9 }, () => ({ spec: 'a', why: 'too many' })) },
    ],
  },
  triage: {
    valid: {
      label: 'test',
      confidence: 'high',
      reason: 'A locator timed out after the redesign.',
      evidence: ["waiting for getByRole('button')"],
    },
    invalid: [
      { label: 'unknown', confidence: 'high', reason: 'not a label', evidence: [] },
      { label: 'test', confidence: 'certain', reason: 'not a confidence', evidence: [] },
      {
        label: 'test',
        confidence: 'low',
        reason: 'too much evidence',
        evidence: Array.from({ length: 6 }, () => 'e'),
      },
    ],
  },
  usability: {
    valid: {
      findings: [
        {
          heuristic: 'errors',
          severity: 2,
          finding: 'A failed run shows its error with no next step.',
          suggestion: 'Link the failing test from the error.',
        },
      ],
    },
    invalid: [
      { findings: [{ heuristic: 'beauty', severity: 2, finding: 'too plain', suggestion: 'add colour' }] },
      { findings: [{ heuristic: 'errors', severity: 5, finding: 'it crashed', suggestion: 'fix it now' }] },
      {},
    ],
  },
};

describe('agent output contracts', () => {
  for (const [agent, schema] of Object.entries(AGENT_OUTPUT_CONTRACTS) as [ContractedAgent, z.ZodType][]) {
    describe(agent, () => {
      it('accepts a valid answer', () => {
        expect(schema.safeParse(cases[agent].valid).error?.issues).toBeUndefined();
      });

      it('refuses each invalid answer', () => {
        for (const bad of cases[agent].invalid)
          expect(schema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false);
      });

      it('converts to the JSON schema the model is given', () => {
        expect(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })).toMatchObject({
          type: 'object',
        });
      });
    });
  }

  it('every agent that asks a model has a contract here', () => {
    const src = path.join(__dirname, '..', 'src');
    const callers = fs
      .readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => /\b(askModel|runAgent)\(/.test(fs.readFileSync(path.join(src, f), 'utf8')))
      .map((f) => f.replaceAll('\\', '/'))
      // The runtime and the shared one-shot call are the plumbing; the kit evals ask for any JSON
      // object on purpose (a skill's own schema scores the answer).
      .filter((f) => !['runtime.ts', 'agent-call.ts', 'kit-eval.ts'].includes(f))
      .map((f) => (f.includes('/') ? f.split('/')[0]! : f.replace(/\.ts$/, '')));
    expect([...new Set(callers)].filter((c) => !(c in AGENT_OUTPUT_CONTRACTS))).toEqual([]);
  });
});
