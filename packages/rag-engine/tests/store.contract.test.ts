// One contract, every store: what the indexer and search rely on behaves the same on each.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  contentHash,
  MemoryVectorStore,
  normalize,
  SqliteVectorStore,
  toFtsQuery,
  queryTerms,
} from '@aiqa/rag-engine';
import type { StoredChunk, VectorStore } from '@aiqa/rag-engine';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-store-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const vec = (...xs: number[]) => normalize(Float32Array.from(xs));
const chunk = (
  p: string,
  i: number,
  heading: string,
  text: string,
  extra: Partial<StoredChunk> = {},
): StoredChunk => ({
  id: `${p}#${i}`,
  path: p,
  source: p.startsWith('docs/adr') ? 'adr' : 'docs',
  heading,
  text,
  hash: contentHash(p, heading, text),
  trust: 'trusted',
  ...extra,
});

const stores: [string, () => VectorStore][] = [
  ['memory', () => new MemoryVectorStore()],
  ['sqlite', () => new SqliteVectorStore(path.join(dir, `${Math.random().toString(36).slice(2)}.db`))],
];

describe.each(stores)('%s store', (_name, make) => {
  async function seeded() {
    const store = make();
    await store.replaceDocument({ path: 'docs/flaky.md', source: 'docs', hash: 'h1', chunks: 2 }, [
      chunk('docs/flaky.md', 0, 'Flaky tests', 'A flaky test passes on retry. Quarantine it with a ticket.', {
        vector: vec(1, 0, 0),
      }),
      chunk('docs/flaky.md', 1, 'Flaky tests > Causes', 'Timing, shared state and network calls.', {
        vector: vec(0.8, 0.6, 0),
      }),
    ]);
    await store.replaceDocument({ path: 'docs/adr/0006-store.md', source: 'adr', hash: 'h2', chunks: 1 }, [
      chunk('docs/adr/0006-store.md', 0, 'Decision', 'The run store uses SQLite with a JSON fallback.', {
        vector: vec(0, 0, 1),
      }),
    ]);
    await store.replaceDocument({ path: 'run-history:x', source: 'run-history', hash: 'h3', chunks: 1 }, [
      chunk('run-history:x', 0, '', 'Timeout waiting for the flaky checkout button.', {
        trust: 'untrusted',
        vector: vec(0.9, 0.1, 0),
      }),
    ]);
    return store;
  }

  it('starts empty, keeps meta, and counts', async () => {
    const store = make();
    expect(await store.getMeta()).toBeUndefined();
    await store.setMeta({ model: 'fake-3', dims: 3, chunkSize: 1500, builtAt: '2026-12-12T00:00:00.000Z' });
    expect(await store.getMeta()).toEqual({
      model: 'fake-3',
      dims: 3,
      chunkSize: 1500,
      builtAt: '2026-12-12T00:00:00.000Z',
    });
    expect(await store.counts()).toEqual({ documents: 0, chunks: 0, vectors: 0 });
    await store.close();
  });

  it('finds by keyword, best first, and nothing for stop words', async () => {
    const store = await seeded();
    const hits = await store.keywordSearch('how do I quarantine a flaky test', 5);
    expect(hits[0]?.chunk.id).toBe('docs/flaky.md#0');
    expect(hits.every((h, i) => i === 0 || (hits[i - 1] as typeof h).score >= h.score)).toBe(true);
    expect(await store.keywordSearch('what is the', 5)).toEqual([]);
    await store.close();
  });

  it('finds by vector, best first, and returns chunks without their vectors', async () => {
    const store = await seeded();
    const hits = await store.vectorSearch(vec(0, 0.1, 1), 2);
    expect(hits[0]?.chunk.path).toBe('docs/adr/0006-store.md');
    expect(hits).toHaveLength(2);
    expect('vector' in (hits[0]?.chunk ?? {})).toBe(false);
    await store.close();
  });

  it('filters by source and by trust', async () => {
    const store = await seeded();
    const adrOnly = await store.vectorSearch(vec(1, 0, 0), 5, { sources: ['adr'] });
    expect(adrOnly.map((h) => h.chunk.source)).toEqual(['adr']);
    const trusted = await store.keywordSearch('flaky', 5, { trustedOnly: true });
    expect(trusted.length).toBeGreaterThan(0);
    expect(trusted.every((h) => h.chunk.trust === 'trusted')).toBe(true);
    await store.close();
  });

  it('replaces a document whole, removes one, and reuses vectors by hash', async () => {
    const store = await seeded();
    const keep = chunk(
      'docs/flaky.md',
      0,
      'Flaky tests',
      'A flaky test passes on retry. Quarantine it with a ticket.',
    );
    const byHash = await store.vectorsByHash([keep.hash, 'nope']);
    expect([...byHash.keys()]).toEqual([keep.hash]);
    expect(byHash.get(keep.hash)?.length).toBe(3);

    await store.replaceDocument({ path: 'docs/flaky.md', source: 'docs', hash: 'h1b', chunks: 1 }, [
      { ...keep, vector: byHash.get(keep.hash) },
    ]);
    expect(await store.getChunks(['docs/flaky.md#1', 'docs/flaky.md#0'])).toMatchObject([
      { id: 'docs/flaky.md#0' },
    ]);
    expect(await store.keywordSearch('network', 5)).toEqual([]);

    await store.removeDocument('run-history:x');
    expect((await store.listDocuments()).map((d) => d.path).sort((a, b) => a.localeCompare(b))).toEqual([
      'docs/adr/0006-store.md',
      'docs/flaky.md',
    ]);
    expect(await store.counts()).toEqual({ documents: 2, chunks: 2, vectors: 2 });
    await store.close();
  });

  it('keeps chunks with no vector for keyword search, and clears everything', async () => {
    const store = make();
    await store.replaceDocument({ path: 'docs/k.md', source: 'docs', hash: 'k', chunks: 1 }, [
      chunk('docs/k.md', 0, 'Keyword', 'only keywords here'),
    ]);
    expect(await store.counts()).toEqual({ documents: 1, chunks: 1, vectors: 0 });
    expect((await store.keywordSearch('keywords', 5)).length).toBe(1);
    expect(await store.vectorSearch(vec(1, 0, 0), 5)).toEqual([]);
    await store.setMeta({ model: 'none', dims: 0, chunkSize: 1500, builtAt: 'x' });
    await store.clear();
    expect(await store.getMeta()).toBeUndefined();
    expect(await store.counts()).toEqual({ documents: 0, chunks: 0, vectors: 0 });
    await store.close();
  });
});

describe('query helpers', () => {
  it('drops stop words and one-letter words, and quotes FTS terms so punctuation is safe', () => {
    expect(queryTerms('How do I fix a flaky "login" test?')).toEqual(['fix', 'flaky', 'login', 'test']);
    expect(toFtsQuery('flaky login')).toBe('"flaky" OR "login"');
  });
});

describe('SqliteVectorStore on disk', () => {
  it('keeps the index between opens', async () => {
    const file = path.join(dir, 'persist.db');
    const first = new SqliteVectorStore(file);
    await first.replaceDocument({ path: 'docs/p.md', source: 'docs', hash: 'p', chunks: 1 }, [
      chunk('docs/p.md', 0, 'Persist', 'kept on disk', { vector: vec(1, 0) }),
    ]);
    await first.close();
    const second = new SqliteVectorStore(file);
    expect(await second.counts()).toEqual({ documents: 1, chunks: 1, vectors: 1 });
    expect((await second.keywordSearch('disk', 5))[0]?.chunk.id).toBe('docs/p.md#0');
    await second.close();
  });
});
