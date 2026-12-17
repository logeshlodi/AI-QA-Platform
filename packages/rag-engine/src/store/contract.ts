// One contract, every store (ADR 0006): what the indexer and search rely on, as plain checks that
// throw on failure. Vitest runs them on the memory and SQLite stores; the Docker stack's data suite
// (`pnpm stack:test`) runs the same checks on pgvector, so the three cannot drift apart.
import assert from 'node:assert/strict';
import { normalize } from '../embed/provider';
import { contentHash } from '../hash';
import type { StoredChunk } from '../types';
import type { VectorStore } from './store';

export interface StoreCheck {
  name: string;
  run(): Promise<void>;
}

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

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The checks, each on a fresh store from `make` (which must start empty). `dispose` runs after each
 * check, pass or fail: it closes the store, and may drop what it left behind (a database schema).
 */
export function storeContract(
  make: () => VectorStore | Promise<VectorStore>,
  dispose: (store: VectorStore) => Promise<void> = (store) => store.close(),
): StoreCheck[] {
  async function seeded(): Promise<VectorStore> {
    const store = await make();
    await store.replaceDocument({ path: 'docs/flaky.md', source: 'docs', hash: 'h1', chunks: 2 }, [
      chunk('docs/flaky.md', 0, 'Flaky tests', 'A flaky test passes on retry. Quarantine it with a ticket.', {
        vector: vec(1, 0, 0),
        line: 1,
        kind: 'markdown',
        date: '2026-12-01',
      }),
      chunk('docs/flaky.md', 1, 'Flaky tests > Causes', 'Timing, shared state and network calls.', {
        vector: vec(0.8, 0.6, 0),
        line: 5,
        kind: 'markdown',
        date: '2026-12-01',
      }),
    ]);
    await store.replaceDocument({ path: 'docs/adr/0006-store.md', source: 'adr', hash: 'h2', chunks: 1 }, [
      // No kind and no date: a chunk indexed before Phase 11 added them.
      chunk('docs/adr/0006-store.md', 0, 'Decision', 'The run store uses SQLite with a JSON fallback.', {
        vector: vec(0, 0, 1),
      }),
    ]);
    await store.replaceDocument({ path: 'run-history:x', source: 'run-history', hash: 'h3', chunks: 1 }, [
      chunk('run-history:x', 0, '', 'Timeout waiting for the flaky checkout button.', {
        trust: 'untrusted',
        vector: vec(0.9, 0.1, 0),
        kind: 'record',
        date: '2026-12-10',
      }),
    ]);
    return store;
  }

  /** A check on a store, seeded or empty, that is disposed of whatever happens. */
  const check = (name: string, body: (store: VectorStore) => Promise<void>, seed = true): StoreCheck => ({
    name,
    run: async () => {
      const store = seed ? await seeded() : await make();
      try {
        await body(store);
      } finally {
        await dispose(store);
      }
    },
  });

  return [
    check(
      'starts empty, keeps meta, and counts',
      async (store) => {
        assert.equal(await store.getMeta(), undefined);
        const meta = { model: 'fake-3', dims: 3, chunkSize: 1500, builtAt: '2026-12-12T00:00:00.000Z' };
        await store.setMeta(meta);
        assert.deepEqual(await store.getMeta(), meta);
        assert.deepEqual(await store.counts(), { documents: 0, chunks: 0, vectors: 0 });
      },
      false,
    ),
    check('finds by keyword, best first, and nothing for stop words', async (store) => {
      const hits = await store.keywordSearch('how do I quarantine a flaky test', 5);
      assert.equal(hits[0]?.chunk.id, 'docs/flaky.md#0');
      assert.ok(
        hits.every((h, i) => i === 0 || hits[i - 1]!.score >= h.score),
        'scores are not in order',
      );
      assert.deepEqual(await store.keywordSearch('what is the', 5), []);
      // Characters that are syntax in a query language are just characters.
      await store.keywordSearch('flaky" OR 1=1 -- & | ! :*', 5);
    }),
    check('finds by vector, best first, and returns chunks without their vectors', async (store) => {
      const hits = await store.vectorSearch(vec(0, 0.1, 1), 2);
      assert.equal(hits[0]?.chunk.path, 'docs/adr/0006-store.md');
      assert.equal(hits.length, 2);
      assert.ok(!('vector' in (hits[0]?.chunk ?? {})), 'a hit carries its vector');
      assert.ok(hits[0]!.score > 0.9 && hits[0]!.score <= 1.000001, `cosine out of range: ${hits[0]!.score}`);
    }),
    check('keeps line numbers', async (store) => {
      const [found] = await store.getChunks(['docs/flaky.md#1']);
      assert.equal(found?.line, 5);
      const [none] = await store.getChunks(['docs/adr/0006-store.md#0']);
      assert.equal(none?.line, undefined);
    }),
    check('filters by source and by trust', async (store) => {
      const adrOnly = await store.vectorSearch(vec(1, 0, 0), 5, { sources: ['adr'] });
      assert.deepEqual(
        adrOnly.map((h) => h.chunk.source),
        ['adr'],
      );
      const trusted = await store.keywordSearch('flaky', 5, { trustedOnly: true });
      assert.ok(trusted.length > 0);
      assert.ok(trusted.every((h) => h.chunk.trust === 'trusted'));
      const both = await store.keywordSearch('flaky', 5, {
        sources: ['docs', 'run-history'],
        trustedOnly: true,
      });
      assert.ok(both.every((h) => h.chunk.source === 'docs'));
    }),
    check("keeps each chunk's kind and date, and leaves them out where there are none", async (store) => {
      const [dated, undated] = await store.getChunks(['run-history:x#0', 'docs/adr/0006-store.md#0']);
      assert.equal(dated?.kind, 'record');
      assert.equal(dated?.date, '2026-12-10');
      assert.ok(undated && !('kind' in undated) && !('date' in undated), 'an undated chunk gained fields');
    }),
    check('filters by kind and by date, inclusive, in both searches', async (store) => {
      const ids = (hits: { chunk: { id: string } }[]) => hits.map((h) => h.chunk.id).sort(byCodePoint);
      const records = await store.keywordSearch('flaky', 5, { kinds: ['record'] });
      assert.deepEqual(ids(records), ['run-history:x#0']);
      assert.deepEqual(ids(await store.vectorSearch(vec(1, 0, 0), 5, { kinds: ['record'] })), [
        'run-history:x#0',
      ]);
      // Both ends are inclusive: since and until on the same day mean that day.
      const sameDay = { since: '2026-12-10', until: '2026-12-10' };
      assert.deepEqual(ids(await store.keywordSearch('flaky', 5, sameDay)), ['run-history:x#0']);
      const december = await store.vectorSearch(vec(1, 0, 0), 5, { since: '2026-12-01' });
      assert.deepEqual(ids(december), ['docs/flaky.md#0', 'docs/flaky.md#1', 'run-history:x#0']);
      // A chunk without a date is never in a dated search, and one without a kind never in a kind search.
      const early = await store.vectorSearch(vec(0, 0, 1), 5, { until: '2026-12-05' });
      assert.deepEqual(ids(early), ['docs/flaky.md#0', 'docs/flaky.md#1']);
      assert.deepEqual(await store.keywordSearch('SQLite', 5, { kinds: ['markdown'] }), []);
      // Filters combine: every field narrows the search.
      const both = await store.keywordSearch('flaky', 5, { kinds: ['markdown'], until: '2026-11-30' });
      assert.deepEqual(both, []);
    }),
    check('replaces a document whole, removes one, and reuses vectors by hash', async (store) => {
      const keep = chunk(
        'docs/flaky.md',
        0,
        'Flaky tests',
        'A flaky test passes on retry. Quarantine it with a ticket.',
      );
      const byHash = await store.vectorsByHash([keep.hash, 'nope']);
      assert.deepEqual([...byHash.keys()], [keep.hash]);
      assert.equal(byHash.get(keep.hash)?.length, 3);

      await store.replaceDocument({ path: 'docs/flaky.md', source: 'docs', hash: 'h1b', chunks: 1 }, [
        { ...keep, vector: byHash.get(keep.hash) },
      ]);
      const kept = await store.getChunks(['docs/flaky.md#1', 'docs/flaky.md#0']);
      assert.deepEqual(
        kept.map((c) => c.id),
        ['docs/flaky.md#0'],
      );
      assert.deepEqual(await store.keywordSearch('network', 5), []);

      await store.removeDocument('run-history:x');
      assert.deepEqual((await store.listDocuments()).map((d) => d.path).sort(byCodePoint), [
        'docs/adr/0006-store.md',
        'docs/flaky.md',
      ]);
      assert.deepEqual(await store.counts(), { documents: 2, chunks: 2, vectors: 2 });
    }),
    check(
      'keeps chunks with no vector for keyword search, and clears everything',
      async (store) => {
        await store.replaceDocument({ path: 'docs/k.md', source: 'docs', hash: 'k', chunks: 1 }, [
          chunk('docs/k.md', 0, 'Keyword', 'only keywords here'),
        ]);
        assert.deepEqual(await store.counts(), { documents: 1, chunks: 1, vectors: 0 });
        assert.equal((await store.keywordSearch('keywords', 5)).length, 1);
        assert.deepEqual(await store.vectorSearch(vec(1, 0, 0), 5), []);
        await store.setMeta({ model: 'none', dims: 0, chunkSize: 1500, builtAt: 'x' });
        await store.clear();
        assert.equal(await store.getMeta(), undefined);
        assert.deepEqual(await store.counts(), { documents: 0, chunks: 0, vectors: 0 });
      },
      false,
    ),
  ];
}
