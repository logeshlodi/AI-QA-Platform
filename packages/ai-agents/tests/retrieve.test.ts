// Unit tests for retrieval: which agents get a retriever, the retrieve tool, and agents that use
// it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readPatchableSources, type HealEvent } from '@aiqa/self-healing-engine';
import {
  generateSpec,
  MemoryRunLog,
  PASSAGE_CHARS,
  planPage,
  RETRIEVE_HINT,
  RETRIEVE_SOURCES,
  retrieveTool,
  retrievingAgents,
  reviewHeals,
  triage,
  TRIAGE_CASES,
  type RetrievedPassage,
  type Retriever,
} from '../src';
import { scriptedModel } from './mock';

const passage = (over: Partial<RetrievedPassage> = {}): RetrievedPassage => ({
  path: 'docs/troubleshooting.md',
  heading: 'Timeouts',
  line: 12,
  source: 'docs',
  trust: 'trusted',
  text: 'A locator timeout on a disabled button usually means the form is still loading.',
  score: 0.8,
  ...over,
});

/** A retriever that remembers what it was asked. */
function recording(found: RetrievedPassage[] = [passage()]) {
  const asked: { query: string; options?: { topK?: number; sources?: readonly string[] } }[] = [];
  const retriever: Retriever = async (query, options) => {
    asked.push({ query, options });
    return found;
  };
  return { retriever, asked };
}

describe('retrievingAgents', () => {
  it('reads all, none and a comma list, and refuses unknown names', () => {
    expect(retrievingAgents('all')).toEqual(Object.keys(RETRIEVE_SOURCES));
    expect(retrievingAgents('')).toEqual(Object.keys(RETRIEVE_SOURCES));
    expect(retrievingAgents(' None ')).toEqual([]);
    expect(retrievingAgents('triage, generator')).toEqual(['triage', 'generator']);
    expect(() => retrievingAgents('triage,healer')).toThrow(/no agent called healer/);
  });
});

describe('retrieveTool', () => {
  it('searches only the sources that help that agent, with the top-k it was given', async () => {
    const { retriever, asked } = recording();
    const tool = retrieveTool('generator', retriever, 3);
    expect(tool).toMatchObject({ name: 'retrieve', kind: 'read' });
    expect(tool.description).toContain('code, domain');
    await tool.run({ query: 'inventory page object' });
    expect(asked).toEqual([
      { query: 'inventory page object', options: { topK: 3, sources: ['code', 'domain'] } },
    ]);
  });

  it('labels each passage with where it came from and how far to trust it, and cuts long text', async () => {
    const long = 'x'.repeat(PASSAGE_CHARS + 50);
    const { retriever } = recording([
      passage(),
      passage({
        path: 'run-history:ui/login.spec.ts',
        line: undefined,
        source: 'run-history',
        trust: 'untrusted',
        text: long,
      }),
    ]);
    const out = (await retrieveTool('triage', retriever).run({ query: 'login timeout' })) as {
      passages: { from: string; trust: string; text: string }[];
    };
    expect(out.passages[0]).toMatchObject({ from: 'docs/troubleshooting.md:12', trust: 'trusted' });
    expect(out.passages[1]).toMatchObject({ from: 'run-history:ui/login.spec.ts', trust: 'untrusted' });
    expect(out.passages[1]!.text).toHaveLength(PASSAGE_CHARS + 1);
    expect(out.passages[1]!.text.endsWith('…')).toBe(true);
  });

  it('says so when nothing is found', async () => {
    const { retriever } = recording([]);
    expect(await retrieveTool('planner', retriever).run({ query: 'checkout' })).toEqual({
      passages: [],
      note: expect.stringMatching(/Nothing relevant/),
    });
  });

  it('rejects a query that is too short to mean anything', () => {
    const { retriever } = recording();
    expect(retrieveTool('triage', retriever).input.safeParse({ query: 'a' }).success).toBe(false);
  });
});

describe('agents with a retriever', () => {
  const PLAN_ANSWER = {
    title: 'Inventory',
    overview: 'The product list.',
    scenarios: [{ title: 'Sort', steps: ['Sort by price'], expected: ['Cheapest first'] }],
  };

  it('triage offers the tool within its budget, adds the hint, and logs the call', async () => {
    const { retriever, asked } = recording();
    const script = scriptedModel([
      { call: 'retrieve', input: { query: 'TypeError in booking client' } },
      { answer: { label: 'test', confidence: 'medium', reason: 'client bug', evidence: [] } },
    ]);
    const log = new MemoryRunLog();
    const input = TRIAGE_CASES.find((c) => c.id === 'typeerror-in-client')!.input;
    const verdict = await triage(input, { model: { model: script.model, label: 'mock' }, log, retriever });
    expect(verdict.label).toBe('test');
    expect(script.toolsOffered[0]).toContain('retrieve');
    expect(JSON.stringify(script.prompts[0])).toContain(RETRIEVE_HINT);
    expect(asked[0]?.options?.sources).toEqual(RETRIEVE_SOURCES.triage);
    expect(log.records[0]?.toolCalls).toEqual(
      expect.arrayContaining([expect.objectContaining({ tool: 'retrieve', status: 'ok' })]),
    );
  });

  it('triage without a retriever works as before: no tool, no hint', async () => {
    const script = scriptedModel([
      { answer: { label: 'test', confidence: 'medium', reason: 'client bug', evidence: [] } },
    ]);
    const input = TRIAGE_CASES.find((c) => c.id === 'typeerror-in-client')!.input;
    await triage(input, { model: { model: script.model, label: 'mock' } });
    expect(script.toolsOffered[0]).not.toContain('retrieve');
    expect(JSON.stringify(script.prompts[0])).not.toContain(RETRIEVE_HINT);
  });

  it('the planner may call retrieve when given one, and offers no tools without it', async () => {
    const { retriever, asked } = recording();
    const withTool = scriptedModel([
      { call: 'retrieve', input: { query: 'inventory sort' } },
      { answer: PLAN_ANSWER },
    ]);
    const page = {
      name: 'inventory',
      url: 'https://www.saucedemo.com/inventory.html',
      snapshot: '- button "Sort"',
    };
    const log = new MemoryRunLog();
    const result = await planPage(page, { model: { model: withTool.model, label: 'mock' }, retriever, log });
    expect(result.plan?.title).toBe('Inventory');
    expect(withTool.toolsOffered[0]).toEqual(['retrieve']);
    expect(asked[0]?.options?.sources).toEqual(RETRIEVE_SOURCES.planner);
    expect(log.records[0]?.toolCalls).toEqual([expect.objectContaining({ tool: 'retrieve' })]);

    const without = scriptedModel([{ answer: PLAN_ANSWER }]);
    await planPage(page, { model: { model: without.model, label: 'mock' } });
    expect(without.toolsOffered[0]).toEqual([]);
  });

  it('the generator stops at its budget of two retrieve calls per attempt', async () => {
    const { retriever, asked } = recording();
    const good =
      "import { expect, test } from '../../src/fixtures';\n\ntest('x', async ({ page }) => { await expect(page).toHaveURL(/inventory/); });";
    const script = scriptedModel([
      { call: 'retrieve', input: { query: 'inventory page object' } },
      { call: 'retrieve', input: { query: 'cart badge fixture' } },
      { call: 'retrieve', input: { query: 'one too many' } },
      { answer: { code: good } },
    ]);
    const result = await generateSpec(
      {
        scenario: PLAN_ANSWER.scenarios[0]!,
        file: 'tests/generated/sort.spec.ts',
        url: 'https://www.saucedemo.com/inventory.html',
        examples: [],
      },
      async () => ({ ok: true }),
      { model: { model: script.model, label: 'mock' }, retriever },
    );
    expect(asked.length).toBeLessThanOrEqual(2);
    expect(asked.every((a) => a.options?.sources === RETRIEVE_SOURCES.generator)).toBe(true);
    expect(['passed', 'failed']).toContain(result.status);
  });

  it('healing review offers retrieve with code and decisions, and still writes nothing without approval', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-heal-retrieve-'));
    fs.mkdirSync(path.join(root, 'src', 'pages'), { recursive: true });
    const file = path.join(root, 'src', 'pages', 'pay.page.ts');
    fs.writeFileSync(
      file,
      "export class PayPage {\n  payButton = () => this.page.locator('#btn-1001');\n}\n",
    );
    const healed: HealEvent = {
      locatorKey: 'PayPage.payButton',
      testId: 't',
      failedSelector: "locator('#btn-1001')",
      suggestion: "page.getByRole('button', { name: 'Pay now' })",
      strategy: 'role',
      score: 0.93,
      outcome: 'healed',
      createdAt: '2026-11-20T10:00:00Z',
    };
    const { retriever } = recording();
    const script = scriptedModel([
      { call: 'retrieve', input: { query: 'PayPage payButton earlier fixes' } },
      { answer: { title: 'Use the role locator', body: 'The id changed every build.' } },
    ]);
    const [review] = await reviewHeals([healed], {
      root,
      sources: readPatchableSources(root),
      model: { model: script.model, label: 'mock' },
      retriever,
    });
    expect(script.toolsOffered[0]).toContain('retrieve');
    expect(review?.status).not.toBe('applied');
    expect(fs.readFileSync(file, 'utf8')).toContain("locator('#btn-1001')");
  });
});
