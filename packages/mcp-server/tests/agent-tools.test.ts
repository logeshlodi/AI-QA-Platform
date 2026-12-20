import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRunLog } from '@aiqa/ai-agents';
import type { ResultRecord, StoredRun } from '@aiqa/reporting-engine';
// The ai-agents package's scripted model: answers a fixed script, so no model is called.
import { scriptedModel } from '../../ai-agents/tests/mock';
import { createPlatformServer, insideRoot, rulesCheck, slugOf, type PlatformData } from '../src';

const GOOD_SPEC = `import { expect, test } from '../../src/fixtures';

test.use({ targetName: 'saucedemo' });

test.describe('Inventory', () => {
  test('sorts by price, low to high', async ({ loginFlow, inventoryPage }) => {
    await loginFlow.loginAs('standard');
    await expect(inventoryPage.title).toHaveText('Products');
  });
});
`;
// waitForTimeout is a must-fix in CONTRIBUTING's rules, so the first attempt goes back to the model.
const BAD_SPEC = GOOD_SPEC.replace(
  "await loginFlow.loginAs('standard');",
  "await loginFlow.loginAs('standard');\n    await inventoryPage.page.waitForTimeout(1000);",
);

const PLAN = {
  title: 'Inventory page',
  overview: 'Sorting and the cart badge on the inventory page.',
  scenarios: [
    { title: 'Sort by price', steps: ['Choose price low to high'], expected: ['The cheapest item is first'] },
  ],
};

const failed = (testId: string, errorMessage: string): ResultRecord => ({
  runId: 'r1',
  testId,
  retry: 0,
  title: `test ${testId}`,
  file: 'journeys/checkout.spec.ts',
  project: 'chromium',
  status: 'failed',
  durationMs: 100,
  errorMessage,
});
const RUNS: StoredRun[] = [
  {
    run: {
      id: 'r1',
      suite: 'ui',
      startedAt: '2026-12-01T10:00:00Z',
      finishedAt: '2026-12-01T10:05:00Z',
      environment: 'local',
    },
    results: [failed('a', 'page.goto: net::ERR_CONNECTION_REFUSED at https://www.saucedemo.com/')],
  },
];

const roots: string[] = [];
const clients: Client[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close();
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

const tempRoot = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-mcp-'));
  roots.push(root);
  return root;
};
const model = (turns: Parameters<typeof scriptedModel>[0]) => ({
  label: 'scripted',
  model: scriptedModel(turns).model,
});

async function connect(data: Partial<PlatformData> = {}) {
  const server = createPlatformServer({
    runs: () => RUNS,
    heals: () => [],
    log: new MemoryRunLog(),
    ...data,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
  clients.push(client);
  return client;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON read back in a test
type Json = Record<string, any>;
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const res = await client.callTool({ name, arguments: args });
  return {
    error: Boolean(res.isError),
    text: (res.content as { text: string }[])[0]!.text,
    data: res.structuredContent as Json,
  };
};

describe('agent tools on the MCP server', () => {
  it('plan_page: a dry run writes nothing; approve writes the plan in the UI framework', async () => {
    const root = tempRoot();
    const client = await connect({ root, model: model([{ answer: PLAN }]) });
    const args = {
      name: 'Inventory',
      url: 'https://www.saucedemo.com/inventory.html',
      snapshot: '- heading "Products"',
    };

    const dry = (await call(client, 'plan_page', args)).data;
    expect(dry).toMatchObject({
      written: false,
      file: 'packages/playwright-framework/specs/inventory.plan.md',
      scenarios: 1,
    });
    expect(dry.markdown).toContain('Sort by price');
    expect(fs.existsSync(path.join(root, dry.file))).toBe(false);

    const wet = (await call(client, 'plan_page', { ...args, approve: true })).data;
    expect(wet.written).toBe(true);
    expect(fs.readFileSync(path.join(root, wet.file), 'utf8')).toBe(wet.markdown);
  });

  it('generate_spec: a must-fix goes back to the model once; approve writes only a passing spec', async () => {
    const root = tempRoot();
    const client = await connect({
      root,
      model: model([{ answer: { code: BAD_SPEC } }, { answer: { code: GOOD_SPEC } }]),
    });
    const res = (
      await call(client, 'generate_spec', {
        scenario: PLAN.scenarios[0],
        file: 'tests/generated/sort-by-price.spec.ts',
        url: 'https://www.saucedemo.com/inventory.html',
        approve: true,
      })
    ).data;
    expect(res).toMatchObject({ status: 'passed', attempts: 2, written: true });
    expect(fs.readFileSync(path.join(root, res.file), 'utf8')).toContain('sorts by price');
  });

  it('generate_spec: refuses a file outside tests/generated', async () => {
    const res = await call(await connect(), 'generate_spec', {
      scenario: PLAN.scenarios[0],
      file: '../../../etc/passwd.spec.ts',
      url: 'https://www.saucedemo.com/',
    });
    expect(res.error).toBe(true);
  });

  it('rulesCheck: passes a clean spec and lists the must-fix lines of another', async () => {
    const check = rulesCheck('tests/generated/x.spec.ts');
    expect(await check(GOOD_SPEC, 1)).toEqual({ ok: true });
    const bad = await check(BAD_SPEC, 1);
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.errors).toMatch(/^line 8: /);
  });

  it('review_spec: the rules with line numbers, without a model', async () => {
    const res = (
      await call(await connect(), 'review_spec', {
        file: 'packages/playwright-framework/tests/generated/x.spec.ts',
        content: BAD_SPEC,
      })
    ).data;
    expect(res.mustFix).toBeGreaterThan(0);
    expect(res.findings.some((f: Json) => f.line === 8 && f.source === 'rules')).toBe(true);
  });

  it('analyse_story: conditions and questions by rules when no model is configured', async () => {
    const story = [
      'As a shopper I want to sort products so that I find cheap ones.',
      'Acceptance criteria:',
      '- Given I am on the inventory page, when I choose "Price (low to high)", then the cheapest product is first',
      '- The page shows fast',
    ].join('\n');
    const res = (await call(await connect(), 'analyse_story', { story })).data;
    expect(res.report.conditions.conditions.length).toBeGreaterThan(0);
    expect(res.markdown).toMatch(/^# /);
  });

  it('draft_bugs: only product failures become reports, and a dry run writes nothing', async () => {
    const root = tempRoot();
    const res = (await call(await connect({ root }), 'draft_bugs', { suite: 'ui' })).data;
    expect(res).toMatchObject({ runId: 'r1', written: 0, bugs: [] });
    expect(res.skipped).toEqual([{ testId: 'a', title: 'test a', label: 'environment' }]);
    expect(fs.existsSync(path.join(root, '.aiqa'))).toBe(false);
  });

  it('release_note: go only when every gate passed', async () => {
    const client = await connect();
    const go = (
      await call(client, 'release_note', {
        release: '1.4.0',
        gates: [{ name: 'unit tests', status: 'pass' }],
      })
    ).data;
    expect(go.decision).toBe('go');
    const noGo = (
      await call(client, 'release_note', {
        release: '1.4.0',
        gates: [
          { name: 'unit tests', status: 'pass' },
          { name: 'security scan', status: 'fail', detail: '2 high findings' },
        ],
      })
    ).data;
    expect(noGo.decision).toBe('no-go');
  });

  it('automate_test_case: reads the case back; with no model there is no spec and nothing is written', async () => {
    const root = tempRoot();
    const text = [
      'Title: Sort by price',
      'Steps:',
      '1. Open https://www.saucedemo.com/inventory.html | The products are shown',
      '2. Choose "Price (low to high)" | The cheapest product is first',
    ].join('\n');
    const res = (await call(await connect({ root }), 'automate_test_case', { text, approve: true })).data;
    expect(res.cases).toBe(1);
    expect(res.specs[0]).toMatchObject({ status: 'no-model', written: false });
    expect(fs.existsSync(path.join(root, 'packages'))).toBe(false);
  });

  it('approve without a repository root is refused, and paths never leave the root', async () => {
    const res = await call(await connect({ model: model([{ answer: PLAN }]) }), 'plan_page', {
      name: 'x',
      url: 'https://www.saucedemo.com/',
      snapshot: '- heading "x"',
      approve: true,
    });
    expect(res.error).toBe(true);
    expect(res.text).toMatch(/Writing is off/);
    expect(() => insideRoot('/repo', '../elsewhere/x')).toThrow(/outside the repository/);
    expect(insideRoot('/repo', 'a/b.md')).toBe(path.resolve('/repo', 'a/b.md'));
    expect(slugOf('Sort by Price, Low to High!')).toBe('sort-by-price-low-to-high');
  });
});
