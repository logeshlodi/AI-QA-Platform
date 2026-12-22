// Unit tests for the indexer: planning what changed, indexing documents and the index status.
import { describe, expect, it } from 'vitest';
import {
  FakeEmbedder,
  indexDocuments,
  indexStatus,
  MemoryVectorStore,
  NoEmbedder,
  planIndex,
} from '@aiqa/rag-engine';
import type { SourceDocument } from '@aiqa/rag-engine';

const doc = (path: string, text: string): SourceDocument => ({
  path,
  source: 'docs',
  kind: 'markdown',
  text,
  trust: 'trusted',
});
const corpus = () => [
  doc('docs/a.md', '# A\n\nAlpha about flaky tests.\n\n## A2\n\nMore alpha.'),
  doc('docs/b.md', '# B\n\nBeta about the run store.'),
  doc('docs/c.md', '# C\n\nGamma about healing.'),
];
const now = () => new Date('2026-12-12T00:00:00.000Z');

describe('planIndex', () => {
  it('sorts documents into new, changed, removed and unchanged', () => {
    const plan = planIndex(
      [doc('a', 'x'), doc('b', 'new text')],
      [
        { path: 'b', source: 'docs', hash: 'old', chunks: 1 },
        { path: 'gone', source: 'docs', hash: 'h', chunks: 1 },
      ],
    );
    expect(plan.added.map((d) => d.path)).toEqual(['a']);
    expect(plan.changed.map((d) => d.path)).toEqual(['b']);
    expect(plan.removed).toEqual(['gone']);
    expect(plan.unchanged).toBe(0);
  });

  it('rewrites a document whose date moved, though its text did not', async () => {
    const store = new MemoryVectorStore();
    const fake = new FakeEmbedder(64);
    const dated = (date: string) => [{ ...doc('docs/a.md', '# A\n\nAlpha.'), date }];
    await indexDocuments({ store, embedder: fake, documents: dated('2026-12-01'), now });
    const again = await indexDocuments({ store, embedder: fake, documents: dated('2026-12-17'), now });
    // Written again with the new date, but the chunk's vector is reused: nothing is embedded.
    expect(again.documents.changed).toBe(1);
    expect(again.chunks).toMatchObject({ embedded: 0, reused: 1 });
    expect((await store.getChunks(['docs/a.md#0']))[0]?.date).toBe('2026-12-17');
  });

  it('refuses two documents with one path', () => {
    expect(() => planIndex([doc('a', 'x'), doc('a', 'y')], [])).toThrow(/share the path a/);
  });
});

describe('indexDocuments', () => {
  it('indexes everything once, then nothing when nothing changed', async () => {
    const store = new MemoryVectorStore();
    const fake = new FakeEmbedder(64);
    const first = await indexDocuments({ store, embedder: fake, documents: corpus(), now });
    expect(first.documents).toEqual({ added: 3, changed: 0, removed: 0, unchanged: 0 });
    expect(first.chunks).toMatchObject({ total: 4, embedded: 4, reused: 0 });
    expect(await store.getMeta()).toEqual({
      model: 'fake-64',
      dims: 64,
      chunkSize: 1500,
      builtAt: '2026-12-12T00:00:00.000Z',
    });

    const second = await indexDocuments({ store, embedder: fake, documents: corpus(), now });
    expect(second.documents).toEqual({ added: 0, changed: 0, removed: 0, unchanged: 3 });
    expect(second.chunks.embedded).toBe(0);
    expect(fake.calls).toHaveLength(1);
  });

  it('re-embeds only the edited chunk of an edited document, and drops a deleted one', async () => {
    const store = new MemoryVectorStore();
    const fake = new FakeEmbedder(64);
    await indexDocuments({ store, embedder: fake, documents: corpus(), now });
    const edited = corpus();
    edited[0] = doc('docs/a.md', '# A\n\nAlpha about flaky tests.\n\n## A2\n\nMore alpha, now edited.');
    const report = await indexDocuments({ store, embedder: fake, documents: edited.slice(0, 2), now });
    expect(report.documents).toEqual({ added: 0, changed: 1, removed: 1, unchanged: 1 });
    expect(report.chunks).toMatchObject({ embedded: 1, reused: 1, total: 3 });
    expect(fake.calls.at(-1)).toHaveLength(1);
    expect(fake.calls.at(-1)?.[0]).toContain('now edited');
    expect(await store.counts()).toEqual({ documents: 2, chunks: 3, vectors: 3 });
  });

  it('refuses to mix two models, and rebuilds when asked', async () => {
    const store = new MemoryVectorStore();
    await indexDocuments({ store, embedder: new FakeEmbedder(64), documents: corpus(), now });
    await expect(
      indexDocuments({ store, embedder: new FakeEmbedder(32), documents: corpus(), now }),
    ).rejects.toThrow(/--rebuild/);
    const rebuilt = await indexDocuments({
      store,
      embedder: new FakeEmbedder(32),
      documents: corpus(),
      rebuild: true,
      now,
    });
    expect(rebuilt.rebuilt).toBe(true);
    expect((await store.getMeta())?.dims).toBe(32);
  });

  it('says to start Ollama, not to rebuild, when the model has gone away', async () => {
    const store = new MemoryVectorStore();
    await indexDocuments({ store, embedder: new FakeEmbedder(64), documents: corpus(), now });
    await expect(
      indexDocuments({ store, embedder: new NoEmbedder(), documents: corpus(), now }),
    ).rejects.toThrow(/Start Ollama/);
    expect((await store.counts()).vectors).toBe(4);
  });

  it('builds a keyword-only index without a model, and adds vectors later without --rebuild', async () => {
    const store = new MemoryVectorStore();
    const keyword = await indexDocuments({ store, embedder: new NoEmbedder(), documents: corpus(), now });
    expect(keyword.model).toBe('none');
    expect(await store.counts()).toEqual({ documents: 3, chunks: 4, vectors: 0 });
    const messages: string[] = [];
    const upgraded = await indexDocuments({
      store,
      embedder: new FakeEmbedder(64),
      documents: corpus(),
      now,
      onProgress: (m) => messages.push(m),
    });
    expect(upgraded.rebuilt).toBe(true);
    expect(await store.counts()).toEqual({ documents: 3, chunks: 4, vectors: 4 });
    expect(messages[0]).toMatch(/keyword-only/);
  });

  it('re-chunks every document when the chunk size changes, reusing vectors where the text is the same', async () => {
    const store = new MemoryVectorStore();
    const fake = new FakeEmbedder(64);
    await indexDocuments({ store, embedder: fake, documents: corpus(), chunkSize: 1500, now });
    const report = await indexDocuments({ store, embedder: fake, documents: corpus(), chunkSize: 1200, now });
    expect(report.documents.changed).toBe(3);
    expect(report.chunks.embedded).toBe(0);
    expect((await store.getMeta())?.chunkSize).toBe(1200);
  });

  it('reports progress per batch', async () => {
    const messages: string[] = [];
    await indexDocuments({
      store: new MemoryVectorStore(),
      embedder: new FakeEmbedder(16),
      documents: corpus(),
      batchSize: 3,
      now,
      onProgress: (m) => messages.push(m),
    });
    expect(messages).toEqual(['Embedded 3 of 4 chunks with fake-16', 'Embedded 4 of 4 chunks with fake-16']);
  });
});

describe('indexStatus', () => {
  it('says there is no index, then lists what changed since it was built', async () => {
    const store = new MemoryVectorStore();
    const empty = await indexStatus(store, corpus());
    expect(empty).toMatchObject({ model: undefined, upToDate: false, location: 'memory' });

    await indexDocuments({ store, embedder: new FakeEmbedder(16), documents: corpus(), now });
    expect((await indexStatus(store, corpus())).upToDate).toBe(true);

    const changed = [
      doc('docs/a.md', '# A\n\nchanged'),
      corpus()[1] as SourceDocument,
      doc('docs/d.md', '# D'),
    ];
    const status = await indexStatus(store, changed);
    expect(status.upToDate).toBe(false);
    expect(status.stale).toEqual({ added: ['docs/d.md'], changed: ['docs/a.md'], removed: ['docs/c.md'] });
    expect(status.counts.chunks).toBe(4);
  });
});
