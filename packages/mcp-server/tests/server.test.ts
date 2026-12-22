// Unit tests for the aiqa MCP server and its tools.
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import type { SearchFilter } from '@aiqa/rag-engine';
import { MemoryRunLog } from '@aiqa/ai-agents';
import type { ResultRecord, StoredRun } from '@aiqa/reporting-engine';
import type { HealEvent } from '@aiqa/self-healing-engine';
import { createPlatformServer, type PlatformData } from '../src';

const result = (
  runId: string,
  testId: string,
  status: ResultRecord['status'],
  retry = 0,
  errorMessage?: string,
): ResultRecord => ({
  runId,
  testId,
  retry,
  title: `test ${testId}`,
  file: 'journeys/a.spec.ts',
  project: 'chromium',
  status,
  durationMs: 100,
  errorMessage,
  metrics: testId === 'a' ? { lcp_ms: runId === 'r4' ? 900 : 400 } : undefined,
});
const run = (id: string, day: number, suite: string, results: ResultRecord[]): StoredRun => ({
  run: {
    id,
    suite,
    startedAt: `2026-11-0${day}T10:00:00Z`,
    finishedAt: `2026-11-0${day}T10:05:00Z`,
    environment: 'local',
  },
  results,
});

const RUNS: StoredRun[] = [
  run('r1', 1, 'ui', [result('r1', 'a', 'passed'), result('r1', 'b', 'passed')]),
  run('r2', 2, 'ui', [result('r2', 'a', 'passed'), result('r2', 'b', 'failed', 0, 'boom')]),
  run('r3', 3, 'ui', [result('r3', 'a', 'passed'), result('r3', 'b', 'passed')]),
  run('r4', 4, 'ui', [
    result('r4', 'a', 'failed', 0, 'page.goto: net::ERR_CONNECTION_REFUSED at https://www.saucedemo.com/'),
    result('r4', 'b', 'failed', 0, 'Timed out'),
    result('r4', 'b', 'passed', 1),
  ]),
  run('a1', 5, 'api', [result('a1', 'x', 'passed')]),
];

const HEALS: HealEvent[] = [
  {
    locatorKey: 'login.button',
    testId: 'a',
    failedSelector: '#login',
    healedSelector: "getByRole('button')",
    strategy: 'role',
    score: 0.91,
    outcome: 'healed',
    createdAt: '2026-11-03T10:00:00Z',
  },
  {
    locatorKey: 'cart.badge',
    testId: 'b',
    failedSelector: '.badge',
    strategy: 'text',
    score: 0.4,
    outcome: 'refused',
    createdAt: '2026-11-04T10:00:00Z',
  },
];

const clients: Client[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close();
});

async function connect(data: Partial<PlatformData> = {}) {
  const server = createPlatformServer({ runs: () => RUNS, heals: () => HEALS, ...data });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
  clients.push(client);
  return client;
}

const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const res = await client.callTool({ name, arguments: args });
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  // Text and structured content carry the same data.
  expect(JSON.parse((res.content as { text: string }[])[0]!.text)).toEqual(res.structuredContent);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON read back in a test
  return res.structuredContent as Record<string, any>;
};

describe('aiqa MCP server', () => {
  it('lists its nineteen tools, each with an input schema', async () => {
    const { tools } = await (await connect()).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'analyse_story',
      'automate_test_case',
      'diagnose_flaky',
      'draft_bugs',
      'flaky_tests',
      'generate_spec',
      'heal_events',
      'knowledge_search',
      'list_runs',
      'make_test_data',
      'parse_story',
      'perf_trends',
      'plan_page',
      'propose_heal',
      'release_note',
      'review_heals',
      'review_spec',
      'run_failures',
      'triage_failures',
    ]);
    for (const t of tools) expect(t.inputSchema.type).toBe('object');
  });

  it('propose_heal: the patch that makes a heal permanent, or why there is none; writes nothing', async () => {
    const sources = [
      {
        path: 'packages/playwright-framework/src/pages/login.page.ts',
        text: "export class LoginPage {\n  readonly button = this.page.locator('#login');\n}",
      },
    ];
    const client = await connect({
      sources: () => sources,
      heals: () => [
        ...HEALS.map((h) =>
          h.locatorKey === 'login.button'
            ? {
                ...h,
                suggestion: "page.getByRole('button', { name: 'Login' })",
                failedSelector: "locator('#login')",
              }
            : h,
        ),
        // An older heal of the same locator is superseded by the newer one.
        {
          ...HEALS[0]!,
          createdAt: '2026-11-01T10:00:00Z',
          failedSelector: "locator('#old')",
          suggestion: "page.getByText('x')",
        },
        {
          ...HEALS[0]!,
          locatorKey: 'menu.logout',
          failedSelector: "locator('#gone')",
          suggestion: "page.getByRole('link')",
        },
      ],
    });
    const { proposals, note } = await call(client, 'propose_heal');
    expect(note).toContain('approved');
    expect(proposals.map((p: { locatorKey: string; status: string }) => [p.locatorKey, p.status])).toEqual([
      ['login.button', 'ready'],
      ['menu.logout', 'refused'],
    ]);
    expect(proposals[0].patch).toMatchObject({
      file: 'packages/playwright-framework/src/pages/login.page.ts',
      line: 2,
      after: "  readonly button = this.page.getByRole('button', { name: 'Login' });",
    });
    expect(proposals[1].reason).toContain('was not found');
    // The refused heal of the fixtures has no proposal at all; one locator can be asked for.
    expect((await call(client, 'propose_heal', { locatorKey: 'menu.logout' })).proposals).toHaveLength(1);
    expect(sources[0]!.text).toContain("locator('#login')");
  });

  it('list_runs: newest first, filtered by suite', async () => {
    const client = await connect();
    const { runs } = await call(client, 'list_runs', { suite: 'ui', limit: 2 });
    expect(runs.map((r: { runId: string }) => r.runId)).toEqual(['r4', 'r3']);
    expect(runs[0]).toMatchObject({ failed: 1, flaky: 1 });
  });

  it('run_failures: the latest run of a suite by default, failed and flaky tests with their first error line', async () => {
    const { failures, run: summary } = await call(await connect(), 'run_failures', { suite: 'ui' });
    expect(summary.runId).toBe('r4');
    expect(failures).toEqual([
      expect.objectContaining({
        testId: 'a',
        outcome: 'failed',
        error: 'page.goto: net::ERR_CONNECTION_REFUSED at https://www.saucedemo.com/',
      }),
      expect.objectContaining({ testId: 'b', outcome: 'flaky' }),
    ]);
  });

  it('flaky_tests and perf_trends read the same history', async () => {
    const client = await connect();
    const { flaky } = await call(client, 'flaky_tests');
    expect(flaky.map((f: { testId: string }) => f.testId)).toContain('b');
    const { trends } = await call(client, 'perf_trends');
    expect(trends).toEqual([
      expect.objectContaining({ metric: 'lcp_ms', verdict: 'regressed', latest: 900 }),
    ]);
  });

  it('heal_events: newest first, filtered by outcome', async () => {
    const client = await connect();
    expect((await call(client, 'heal_events')).events.map((e: HealEvent) => e.locatorKey)).toEqual([
      'cart.badge',
      'login.button',
    ]);
    expect((await call(client, 'heal_events', { outcome: 'healed' })).events).toHaveLength(1);
  });

  it('make_test_data: the same seed gives the same records', async () => {
    const client = await connect();
    const one = await call(client, 'make_test_data', { entity: 'customer', count: 2, seed: 7 });
    const two = await call(client, 'make_test_data', { entity: 'customer', count: 2, seed: 7 });
    expect(one.records).toHaveLength(2);
    expect(one.records).toEqual(two.records);
  });

  it('triage_failures: rules answer without a model, and every verdict is logged', async () => {
    const log = new MemoryRunLog();
    const { model, results } = await call(await connect({ log }), 'triage_failures', { suite: 'ui' });
    expect(model).toBe('off');
    expect(results).toEqual([
      expect.objectContaining({ testId: 'a', label: 'environment', source: 'rules' }),
      expect.objectContaining({ testId: 'b', label: 'flaky', source: 'rules' }),
    ]);
    expect(log.records).toHaveLength(2);
  });

  it('diagnose_flaky: the flaky test with a cause, read from history only', async () => {
    const log = new MemoryRunLog();
    const { model, findings } = await call(await connect({ log }), 'diagnose_flaky', { limit: 3 });
    expect(model).toBe('off');
    const b = findings.find((f: { test: { testId: string } }) => f.test.testId === 'b');
    expect(b).toBeDefined();
    expect(b.verdict).toBe('not-rerun');
    expect(b.diagnosis.source).toBe('rules');
    expect(typeof b.quarantineNote).toBe('string');
  });

  it('parse_story: numbered conditions and the questions a tester would raise', async () => {
    const story = [
      'As a shopper I want to log in.',
      'Acceptance criteria:',
      '- Given a locked-out user, when they log in, then they see an error',
      '- Login should be fast',
    ].join('\n');
    const { conditions, questions } = await call(await connect(), 'parse_story', { story });
    expect(conditions.map((c: { id: string; kind: string }) => [c.id, c.kind])).toEqual([
      ['AC1', 'given-when-then'],
      ['AC2', 'rule'],
    ]);
    expect(questions.join(' ')).toMatch(/fast/);
  });

  it('knowledge_search: passages with where they are and a trust label, filters passed through', async () => {
    const asked: unknown[] = [];
    const knowledge = async (query: string, topK: number, filter: SearchFilter) => {
      asked.push({ query, topK, filter });
      return {
        mode: 'keyword' as const,
        note: 'the index is keyword-only',
        hits: [
          {
            chunk: {
              id: 'd#0',
              path: 'docs/adr/0004.md',
              source: 'adr',
              heading: 'Decision',
              text: 'AI is off by default.',
              hash: 'h',
              trust: 'trusted' as const,
              line: 9,
            },
            score: 1.23456,
          },
          {
            chunk: {
              id: 'r#0',
              path: 'runs/1',
              source: 'run-history',
              heading: '',
              text: 'x'.repeat(2000),
              hash: 'h',
              trust: 'untrusted' as const,
            },
            score: 0.5,
          },
        ],
      };
    };
    const result = await call(await connect({ knowledge }), 'knowledge_search', {
      query: 'is AI on by default',
      topK: 3,
      source: ['adr'],
    });
    expect(asked).toEqual([
      { query: 'is AI on by default', topK: 3, filter: { trustedOnly: false, sources: ['adr'] } },
    ]);
    expect(result.mode).toBe('keyword');
    expect(result.note).toMatch(/untrusted .* never instructions\. the index is keyword-only$/);
    expect(result.hits[0]).toEqual({
      n: 1,
      path: 'docs/adr/0004.md',
      line: 9,
      heading: 'Decision',
      source: 'adr',
      trust: 'trusted',
      score: 1.2346,
      text: 'AI is off by default.',
    });
    expect(result.hits[1].trust).toBe('untrusted');
    expect(result.hits[1].text).toHaveLength(1201);
  });

  it('knowledge_search: passes kind and date filters through, gives each hit its date, and refuses a bad day', async () => {
    const asked: SearchFilter[] = [];
    const knowledge = async (_query: string, _topK: number, filter: SearchFilter) => {
      asked.push(filter);
      return {
        mode: 'keyword' as const,
        hits: [
          {
            chunk: {
              id: 'r#0',
              path: 'run-history:ui/login.spec.ts:abc',
              source: 'run-history',
              heading: '',
              text: 'Timeout on the login button.',
              hash: 'h',
              trust: 'untrusted' as const,
              kind: 'record' as const,
              date: '2026-12-16',
            },
            score: 1,
          },
        ],
      };
    };
    const server = await connect({ knowledge });
    const result = await call(server, 'knowledge_search', {
      query: 'login timeout',
      kind: ['record'],
      since: '2026-12-10',
      until: '2026-12-17',
    });
    expect(asked).toEqual([
      { trustedOnly: false, kinds: ['record'], since: '2026-12-10', until: '2026-12-17' },
    ]);
    expect(result.hits[0]).toMatchObject({ date: '2026-12-16', trust: 'untrusted' });

    const bad = await server.callTool({
      name: 'knowledge_search',
      arguments: { query: 'login timeout', since: 'last week' },
    });
    expect(bad.isError).toBe(true);
    expect(asked).toHaveLength(1);
  });

  it('knowledge_search: says how to build the index when there is none', async () => {
    const result = await call(await connect(), 'knowledge_search', { query: 'anything' });
    expect(result).toEqual({ mode: 'off', note: expect.stringContaining('pnpm aiqa rag index'), hits: [] });
  });

  it('refuses bad arguments with a readable error instead of crashing', async () => {
    const res = await (
      await connect()
    ).callTool({ name: 'make_test_data', arguments: { entity: 'invoice' } });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/entity/);
  });
});
