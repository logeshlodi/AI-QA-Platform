// Unit tests for the retrievers agents use: passages from the store and from the knowledge sources.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseEnv } from '@aiqa/shared';
import {
  FakeEmbedder,
  indexDocuments,
  knowledgeRetriever,
  MemoryVectorStore,
  storeRetriever,
  toPassages,
  type SourceDocument,
} from '@aiqa/rag-engine';

const documents: SourceDocument[] = [
  {
    path: 'docs/heal.md',
    source: 'docs',
    kind: 'markdown',
    trust: 'trusted',
    text: '# Healing\n\nHealing proposes a locator and never rewrites source files.',
  },
  {
    path: 'src/pages/pay.page.ts',
    source: 'code',
    kind: 'typescript',
    trust: 'trusted',
    text: "export class PayPage {\n  payButton = () => this.page.locator('#pay');\n}\n",
  },
];

async function store() {
  const s = new MemoryVectorStore();
  await indexDocuments({ store: s, embedder: new FakeEmbedder(), documents });
  return s;
}

describe('toPassages', () => {
  it('keeps where a passage is, its source, trust and score, and leaves out a missing line', () => {
    const chunk = {
      id: 'a',
      documentPath: 'docs/a.md',
      path: 'docs/a.md',
      heading: 'A',
      source: 'docs',
      trust: 'trusted' as const,
      text: 'text',
    };
    const [p] = toPassages([{ chunk, score: 0.5 } as never]);
    expect(p).toEqual({
      path: 'docs/a.md',
      heading: 'A',
      source: 'docs',
      trust: 'trusted',
      text: 'text',
      score: 0.5,
    });
    expect(toPassages([{ chunk: { ...chunk, line: 7 }, score: 0.5 } as never])[0]?.line).toBe(7);
  });
});

describe('storeRetriever', () => {
  it('finds passages and keeps to the sources it is asked for', async () => {
    const retrieve = storeRetriever(await store(), new FakeEmbedder());
    const any = await retrieve('Does healing rewrite source files?');
    expect(any[0]?.path).toBe('docs/heal.md');
    const codeOnly = await retrieve('Does healing rewrite source files?', { sources: ['code'] });
    expect(codeOnly.every((p) => p.source === 'code')).toBe(true);
  });

  it('gives at most top-k passages', async () => {
    const retrieve = storeRetriever(await store(), new FakeEmbedder(), 1);
    expect((await retrieve('healing locator page')).length).toBeLessThanOrEqual(1);
  });
});

describe('knowledgeRetriever', () => {
  it('is off unless RAG_ENABLED is true', () => {
    expect(knowledgeRetriever(parseEnv({}))).toEqual({ reason: 'RAG_ENABLED is not true' });
  });

  it('is off when there is no index yet, and says how to build one', () => {
    const missing = path.join(os.tmpdir(), `aiqa-no-index-${Date.now()}.db`);
    const found = knowledgeRetriever(parseEnv({ RAG_ENABLED: 'true' }), missing);
    expect(found.retriever).toBeUndefined();
    expect(found.reason).toMatch(/pnpm aiqa rag index/);
  });

  it('is on with an index file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-index-'));
    const file = path.join(dir, 'index.db');
    fs.writeFileSync(file, '');
    expect(knowledgeRetriever(parseEnv({ RAG_ENABLED: 'true' }), file).retriever).toBeTypeOf('function');
  });
});
