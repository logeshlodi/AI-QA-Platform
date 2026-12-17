// Structured lookups over the domain records (Phase 11, A5): what a question names, which records
// it gets, how they are cited, and how they sit in front of the search hits.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DOMAIN_DIR,
  indexDocuments,
  lookupRecords,
  lookupThenSearch,
  MemoryVectorStore,
  NoEmbedder,
  planLookup,
  readDomainRecords,
  recordHit,
  search,
  stems,
  type DomainRecord,
} from '@aiqa/rag-engine';

const record = (over: Partial<DomainRecord> & Pick<DomainRecord, 'id' | 'kind' | 'name'>): DomainRecord => ({
  summary: '',
  file: `${DOMAIN_DIR}/${over.kind}.jsonl`,
  line: 1,
  ...over,
});

const records: DomainRecord[] = [
  record({
    id: 'order-service.endpoint.post-orders',
    kind: 'endpoint',
    name: 'POST /orders',
    summary: 'Places an order',
    service: 'order-service',
    source: { file: 'apps/order-service/src/api.ts', line: 12 },
  }),
  record({
    id: 'web.endpoint.post-api-chat',
    kind: 'endpoint',
    name: 'POST /api/chat',
    summary: 'Chat',
    service: 'web',
  }),
  record({
    id: 'order-service.business-rule.lock',
    kind: 'business-rule',
    name: 'Product rows are locked in SKU order',
    summary: 'Two orders queue instead of deadlocking',
    service: 'order-service',
    line: 3,
  }),
  record({
    id: 'ci.scheduled-job.mutation-weekly',
    kind: 'scheduled-job',
    name: 'Mutation testing weekly',
    summary: 'Runs on Sundays',
    service: 'ci',
    details: { cron: '30 2 * * 0' },
  }),
];

describe('planning a lookup', () => {
  it('stems words so a question and a record meet on the root', () => {
    expect(stems('Which rules run weekly?')).toEqual(['rule', 'run', 'week']);
  });

  it('names a service only by a phrase that cannot be an everyday word', () => {
    expect(planLookup('endpoints of the order service', records).services).toEqual(['order-service']);
    expect(planLookup('what does @aiqa/web expose', records).services).toEqual(['web']);
    expect(planLookup('the web app endpoints', records).services).toEqual(['web']);
    expect(planLookup('which web page is slow', records).services).toEqual([]);
  });
});

describe('looking records up', () => {
  it("gives a service's records of the kind asked for", () => {
    expect(lookupRecords('Which endpoints does the order service have?', records).map((r) => r.id)).toEqual([
      'order-service.endpoint.post-orders',
    ]);
  });

  it('needs a kind word, so a question that only names a service is left to the search', () => {
    expect(lookupRecords("How do I follow a test into the order service's logs?", records)).toEqual([]);
  });

  it('with a kind only, keeps records that share a word with the question', () => {
    expect(lookupRecords('Which job runs once a week?', records).map((r) => r.id)).toEqual([
      'ci.scheduled-job.mutation-weekly',
    ]);
    expect(lookupRecords('Why do the agents apply rules before the model?', records)).toEqual([]);
  });

  it('cites the record file and its line, and the code it came from', () => {
    const hit = recordHit(records[0] as DomainRecord);
    expect(hit.chunk).toMatchObject({
      path: 'memories/repo/domain/endpoint.jsonl',
      line: 1,
      trust: 'trusted',
    });
    expect(hit.chunk.heading).toBe('endpoint: POST /orders');
    expect(hit.chunk.text).toContain('From: apps/order-service/src/api.ts:12');
    expect(recordHit(records[3] as DomainRecord).chunk.text).toContain('Details: {"cron":"30 2 * * 0"}');
  });
});

describe('reading the records', () => {
  it('reads each record file with line numbers, and skips the summary and broken lines', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-domain-'));
    fs.writeFileSync(
      path.join(dir, 'endpoint.jsonl'),
      `${JSON.stringify({ id: 'a', kind: 'endpoint', name: 'GET /a', summary: 'A' })}\nnot json\n{"id":"b"}\n`,
    );
    fs.writeFileSync(
      path.join(dir, 'domain-summary.jsonl'),
      '{"id":"x","kind":"endpoint","name":"x","summary":"x"}\n',
    );
    expect(readDomainRecords(dir)).toEqual([
      {
        id: 'a',
        kind: 'endpoint',
        name: 'GET /a',
        summary: 'A',
        file: 'memories/repo/domain/endpoint.jsonl',
        line: 1,
      },
    ]);
    expect(readDomainRecords(path.join(dir, 'missing'))).toEqual([]);
  });

  it("reads the repository's own records", () => {
    expect(readDomainRecords().some((r) => r.kind === 'endpoint')).toBe(true);
  });
});

describe('lookup, then search', () => {
  async function index() {
    const store = new MemoryVectorStore();
    const embedder = new NoEmbedder();
    await indexDocuments({
      store,
      embedder,
      documents: [
        {
          path: 'docs/orders.md',
          source: 'docs',
          kind: 'markdown',
          trust: 'trusted',
          text: '# Orders\n\nThe order service endpoints take JSON.',
        },
      ],
    });
    return { store, embedder };
  }

  it('puts the records first and the search hits after them, within topK', async () => {
    const { store, embedder } = await index();
    const query = 'Which endpoints does the order service have?';
    const result = await lookupThenSearch({ store, embedder, query, topK: 2, records });
    expect(result.lookedUp).toBe(1);
    expect(result.hits.map((h) => h.chunk.path)).toEqual([
      'memories/repo/domain/endpoint.jsonl',
      'docs/orders.md',
    ]);
  });

  it('is the plain search when nothing is looked up, or the filter leaves the domain out', async () => {
    const { store, embedder } = await index();
    const plain = await search({ store, embedder, query: 'order service', topK: 2 });
    const none = await lookupThenSearch({ store, embedder, query: 'order service', topK: 2, records });
    expect(none).toEqual({ ...plain, lookedUp: 0, queries: ['order service'] });
    const filtered = await lookupThenSearch({
      store,
      embedder,
      query: 'order service endpoints',
      topK: 2,
      records,
      filter: { sources: ['docs'] },
    });
    expect(filtered.lookedUp).toBe(0);
  });
});
