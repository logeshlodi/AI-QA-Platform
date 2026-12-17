// One contract, every store: what the indexer and search rely on behaves the same on each.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  contentHash,
  fromVectorLiteral,
  MemoryVectorStore,
  normalize,
  PgVectorStore,
  SqliteVectorStore,
  storeContract,
  toFtsQuery,
  toVectorLiteral,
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
  source: 'docs',
  heading,
  text,
  hash: contentHash(p, heading, text),
  trust: 'trusted',
  ...extra,
});

// pgvector runs here only when a database is given (RAG_TEST_DATABASE_URL); `pnpm stack:test` always
// runs it, in the data suite, against the stack's pgvector container.
const pgUrl = process.env.RAG_TEST_DATABASE_URL;
const stores: [string, () => VectorStore, ((s: VectorStore) => Promise<void>) | undefined][] = [
  ['memory', () => new MemoryVectorStore(), undefined],
  [
    'sqlite',
    () => new SqliteVectorStore(path.join(dir, `${Math.random().toString(36).slice(2)}.db`)),
    undefined,
  ],
  ...(pgUrl
    ? ([
        [
          'pgvector',
          () => new PgVectorStore(pgUrl, `rag_test_${Math.random().toString(36).slice(2, 10)}`),
          async (s: VectorStore) => {
            await (s as PgVectorStore).dropSchema();
            await s.close();
          },
        ],
      ] satisfies typeof stores)
    : []),
];

describe.each(stores)('%s store', (_name, make, dispose) => {
  for (const check of storeContract(make, dispose)) it(check.name, check.run);
});

describe('query helpers', () => {
  it('drops stop words and one-letter words, and quotes FTS terms so punctuation is safe', () => {
    expect(queryTerms('How do I fix a flaky "login" test?')).toEqual(['fix', 'flaky', 'login', 'test']);
    expect(toFtsQuery('flaky login')).toBe('"flaky" OR "login"');
  });

  it("writes and reads pgvector's text form", () => {
    expect(toVectorLiteral(Float32Array.from([0.5, -1, 0]))).toBe('[0.5,-1,0]');
    expect(Array.from(fromVectorLiteral('[0.5,-1,0]'))).toEqual([0.5, -1, 0]);
    expect(fromVectorLiteral('[]')).toHaveLength(0);
  });
});

describe('PgVectorStore', () => {
  it('names only the database in messages, never the password', () => {
    const store = new PgVectorStore('postgres://aiqa:secret@db:5432/rag');
    expect(store.location).toBe('postgres:rag');
    expect(new PgVectorStore('postgres://aiqa:secret@db:5432/rag', 'rag_x').location).toBe(
      'postgres:rag/rag_x',
    );
    void store.close();
  });

  it('refuses a schema name that is not a plain identifier', () => {
    expect(() => new PgVectorStore('postgres://db/rag', 'x; DROP TABLE y')).toThrow(/Not a schema name/);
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

describe('SqliteVectorStore on an index built before Phase 11', () => {
  it('adds the kind and date columns, keeps the old rows, and filters them out of dated searches', async () => {
    const file = path.join(dir, 'old.db');
    // The chunks table as Phase 10 created it: no kind and no date columns.
    const { DatabaseSync } = (await import('node:sqlite')) as typeof import('node:sqlite');
    const old = new DatabaseSync(file);
    old.exec(`
      CREATE TABLE chunks (
        rowid INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, path TEXT NOT NULL, source TEXT NOT NULL,
        heading TEXT NOT NULL, text TEXT NOT NULL, hash TEXT NOT NULL, trust TEXT NOT NULL, line INTEGER,
        vector BLOB
      );
      INSERT INTO chunks (id, path, source, heading, text, hash, trust)
        VALUES ('docs/o.md#0', 'docs/o.md', 'docs', 'Old', 'an old chunk', 'h', 'trusted');
    `);
    old.close();

    const store = new SqliteVectorStore(file);
    const [kept] = await store.getChunks(['docs/o.md#0']);
    expect(kept).toMatchObject({ id: 'docs/o.md#0', text: 'an old chunk' });
    expect(kept).not.toHaveProperty('kind');
    expect(await store.vectorSearch(vec(1, 0), 5, { since: '2000-01-01' })).toEqual([]);
    await store.replaceDocument({ path: 'docs/n.md', source: 'docs', hash: 'n', chunks: 1 }, [
      chunk('docs/n.md', 0, 'New', 'a new chunk', { kind: 'markdown', date: '2026-12-17' }),
    ]);
    expect((await store.getChunks(['docs/n.md#0']))[0]).toMatchObject({
      kind: 'markdown',
      date: '2026-12-17',
    });
    await store.close();
  });
});
