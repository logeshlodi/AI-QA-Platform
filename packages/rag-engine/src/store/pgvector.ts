// The index on Postgres with the pgvector extension (Phase 10 R4): for the Docker stack and the
// Kubernetes cluster, where the web app's "Ask the docs" panel and the agents share one index
// instead of a SQLite file on one machine. Same contract as the SQLite and memory stores (ADR 0006).
//
// Keyword search is BM25 in SQL over each chunk's words (tokenized here, as the memory store does, and
// kept as a text[] with a GIN index), because Postgres' own ts_rank has no inverse document frequency:
// tried first, it put common words first and found 35 % of the golden answers in the top 5 against
// BM25's 85 %. Vector search is pgvector's cosine distance. The embedding column
// has no fixed size, so one schema serves any model; the index meta says which model filled it. With
// a few thousand chunks a sequential scan answers in milliseconds, so no HNSW index is created: that
// needs a fixed size and is worth adding only for a much larger corpus (ADR 0020).
import pg from 'pg';
import type { Chunk, DocumentKind, Hit, IndexMeta, SearchFilter, StoredChunk } from '../types';
import { tokenize } from '../embed/fake';
import { queryTerms, type DocumentRecord, type StoreCounts, type VectorStore } from './store';

interface ChunkRow {
  id: string;
  path: string;
  source: string;
  heading: string;
  text: string;
  hash: string;
  trust: 'trusted' | 'untrusted';
  line: number | null;
  kind: DocumentKind | null;
  date: string | null;
  score?: number;
}

const TABLES = `
CREATE TABLE IF NOT EXISTS rag_meta (
  id      int PRIMARY KEY CHECK (id = 1),
  meta    jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS rag_documents (
  path    text PRIMARY KEY,
  source  text NOT NULL,
  hash    text NOT NULL,
  chunks  int  NOT NULL
);
CREATE TABLE IF NOT EXISTS rag_chunks (
  id        text PRIMARY KEY,
  path      text NOT NULL REFERENCES rag_documents(path) ON DELETE CASCADE,
  source    text NOT NULL,
  heading   text NOT NULL,
  text      text NOT NULL,
  hash      text NOT NULL,
  trust     text NOT NULL CHECK (trust IN ('trusted', 'untrusted')),
  line      int,
  embedding vector,
  -- The words BM25 counts: the heading twice (as SQLite weights it 2 to 1), then the text.
  terms     text[] NOT NULL
);
-- Added in Phase 11 for metadata filters; an older table gains them here, NULL until re-indexed.
ALTER TABLE rag_chunks ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE rag_chunks ADD COLUMN IF NOT EXISTS date text;
CREATE INDEX IF NOT EXISTS rag_chunks_path ON rag_chunks (path);
CREATE INDEX IF NOT EXISTS rag_chunks_hash ON rag_chunks (hash);
CREATE INDEX IF NOT EXISTS rag_chunks_terms ON rag_chunks USING gin (terms);
`;

/** pgvector's text form, "[0.1,0.2]": sent as a parameter, never spliced into SQL. */
export const toVectorLiteral = (v: Float32Array): string => `[${Array.from(v).join(',')}]`;

export function fromVectorLiteral(text: string): Float32Array {
  const inner = text.trim().replace(/^\[/, '').replace(/\]$/, '');
  return inner ? Float32Array.from(inner.split(',').map(Number)) : new Float32Array();
}

/** WHERE clauses and parameters for a filter, numbered after the parameters already used. */
function filterSql(filter: SearchFilter = {}, used: number): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  if (filter.sources?.length) {
    params.push(filter.sources);
    parts.push(`source = ANY($${used + params.length})`);
  }
  if (filter.trustedOnly) parts.push(`trust = 'trusted'`);
  if (filter.kinds?.length) {
    params.push(filter.kinds);
    parts.push(`kind = ANY($${used + params.length})`);
  }
  // YYYY-MM-DD text compares as dates do; a NULL date fails the comparison, as in matchesFilter.
  if (filter.since) {
    params.push(filter.since);
    parts.push(`date >= $${used + params.length}`);
  }
  if (filter.until) {
    params.push(filter.until);
    parts.push(`date <= $${used + params.length}`);
  }
  return { sql: parts.map((p) => ` AND ${p}`).join(''), params };
}

function toChunk(row: ChunkRow): Chunk {
  return {
    id: row.id,
    path: row.path,
    source: row.source,
    heading: row.heading,
    text: row.text,
    hash: row.hash,
    trust: row.trust,
    ...(row.line ? { line: row.line } : {}),
    ...(row.kind ? { kind: row.kind } : {}),
    ...(row.date ? { date: row.date } : {}),
  };
}

const CHUNK_COLUMNS = 'id, path, source, heading, text, hash, trust, line, kind, date';

/** BM25's usual constants, the same as the memory store's. */
const K1 = 1.2;
const B = 0.75;

/** Any fixed number: the advisory lock that serialises first-time setup across stores. */
const SETUP_LOCK = 20_020_420;

export class PgVectorStore implements VectorStore {
  readonly kind = 'pgvector';
  readonly location: string;
  private readonly pool: pg.Pool;
  private ready: Promise<void> | undefined;

  /**
   * @param connectionString a postgres:// URL (RAG_DATABASE_URL)
   * @param schema where the tables live: `public` by default; the contract tests give each run its own
   */
  constructor(
    connectionString: string,
    private readonly schema = 'public',
  ) {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) throw new Error(`Not a schema name: ${schema}`);
    // The extension's type lives in public, so it stays on the path after the index's own schema.
    this.pool = new pg.Pool({ connectionString, max: 4, options: `-c search_path=${schema},public` });
    // The database name only: the URL can hold a password, and `location` goes into messages.
    const database = new URL(connectionString).pathname.replace(/^\//, '') || 'postgres';
    this.location = `postgres:${database}${schema === 'public' ? '' : `/${schema}`}`;
  }

  /**
   * Creates the extension, the schema and the tables once, on first use. Under one advisory lock,
   * because two stores setting up a fresh database at once (parallel test workers) would otherwise
   * both try to create the extension, and `IF NOT EXISTS` does not stop that race.
   */
  private db(): Promise<pg.Pool> {
    this.ready ??= (async () => {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock($1)', [SETUP_LOCK]);
        await client.query('CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public');
        await client.query(`CREATE SCHEMA IF NOT EXISTS ${this.schema}`);
        await client.query(TABLES);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        this.ready = undefined; // the next call tries again
        throw error;
      } finally {
        client.release();
      }
    })();
    return this.ready.then(() => this.pool);
  }

  /** Drops this store's schema and everything in it: for the contract tests' own schemas only. */
  async dropSchema(): Promise<void> {
    if (this.schema === 'public') throw new Error('Refusing to drop the public schema.');
    await this.pool.query(`DROP SCHEMA IF EXISTS ${this.schema} CASCADE`);
  }

  async getMeta(): Promise<IndexMeta | undefined> {
    const { rows } = await (
      await this.db()
    ).query<{ meta: IndexMeta }>('SELECT meta FROM rag_meta WHERE id = 1');
    return rows[0]?.meta;
  }

  async setMeta(meta: IndexMeta): Promise<void> {
    await (
      await this.db()
    ).query(
      'INSERT INTO rag_meta (id, meta) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET meta = EXCLUDED.meta',
      [JSON.stringify(meta)],
    );
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    const { rows } = await (
      await this.db()
    ).query<DocumentRecord>('SELECT path, source, hash, chunks FROM rag_documents ORDER BY path COLLATE "C"');
    return rows;
  }

  async replaceDocument(doc: DocumentRecord, chunks: StoredChunk[]): Promise<void> {
    const client = await (await this.db()).connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM rag_chunks WHERE path = $1', [doc.path]);
      await client.query(
        `INSERT INTO rag_documents (path, source, hash, chunks) VALUES ($1, $2, $3, $4)
         ON CONFLICT (path) DO UPDATE SET source = EXCLUDED.source, hash = EXCLUDED.hash, chunks = EXCLUDED.chunks`,
        [doc.path, doc.source, doc.hash, doc.chunks],
      );
      for (const c of chunks)
        await client.query(
          `INSERT INTO rag_chunks (id, path, source, heading, text, hash, trust, line, embedding, terms, kind, date)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::vector, $10, $11, $12)`,
          [
            c.id,
            doc.path,
            c.source,
            c.heading,
            c.text,
            c.hash,
            c.trust,
            c.line ?? null,
            c.vector && c.vector.length > 0 ? toVectorLiteral(c.vector) : null,
            [...tokenize(c.heading), ...tokenize(c.heading), ...tokenize(c.text)],
            c.kind ?? null,
            c.date ?? null,
          ],
        );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async removeDocument(path: string): Promise<void> {
    await (await this.db()).query('DELETE FROM rag_documents WHERE path = $1', [path]);
  }

  async vectorsByHash(hashes: string[]): Promise<Map<string, Float32Array>> {
    const found = new Map<string, Float32Array>();
    if (!hashes.length) return found;
    const { rows } = await (
      await this.db()
    ).query<{ hash: string; embedding: string }>(
      `SELECT DISTINCT ON (hash) hash, embedding::text AS embedding
       FROM rag_chunks WHERE hash = ANY($1) AND embedding IS NOT NULL`,
      [hashes],
    );
    for (const row of rows) found.set(row.hash, fromVectorLiteral(row.embedding));
    return found;
  }

  async keywordSearch(query: string, limit: number, filter?: SearchFilter): Promise<Hit[]> {
    const terms = queryTerms(query);
    if (!terms.length) return [];
    // The same BM25 as the memory store: N, the average length and each term's document frequency are
    // taken over the chunks the filter lets through. Terms go in as one array parameter.
    const where = filterSql(filter, 2);
    const { rows } = await (
      await this.db()
    ).query<ChunkRow>(
      `WITH q(term) AS (SELECT DISTINCT unnest($1::text[])),
       pool AS (SELECT * FROM rag_chunks WHERE true${where.sql}),
       stats AS (SELECT count(*)::float8 AS n, avg(cardinality(terms))::float8 AS avgdl FROM pool),
       df AS (SELECT q.term, count(p.id)::float8 AS df FROM q LEFT JOIN pool p ON p.terms @> ARRAY[q.term] GROUP BY q.term),
       scored AS (
         SELECT p.id, sum(
           ln(1 + (s.n - df.df + 0.5) / (df.df + 0.5)) * t.tf * ${K1 + 1}
           / (t.tf + ${K1} * (1 - ${B} + ${B} * cardinality(p.terms) / s.avgdl))
         ) AS score
         FROM pool p CROSS JOIN stats s CROSS JOIN df
         CROSS JOIN LATERAL (SELECT cardinality(array_positions(p.terms, df.term))::float8 AS tf) t
         WHERE p.terms && $1::text[] AND t.tf > 0
         GROUP BY p.id
       )
       SELECT ${CHUNK_COLUMNS.split(', ')
         .map((c) => `c.${c}`)
         .join(', ')}, scored.score
       FROM scored JOIN rag_chunks c USING (id)
       ORDER BY scored.score DESC, c.id COLLATE "C" LIMIT $2`,
      [terms, limit, ...where.params],
    );
    return rows.map((r) => ({ chunk: toChunk(r), score: Number(r.score) }));
  }

  async vectorSearch(vector: Float32Array, limit: number, filter?: SearchFilter): Promise<Hit[]> {
    if (!vector.length) return [];
    const where = filterSql(filter, 3);
    const { rows } = await (
      await this.db()
    ).query<ChunkRow>(
      `SELECT ${CHUNK_COLUMNS}, 1 - (embedding <=> $1::vector) AS score
       FROM rag_chunks
       WHERE embedding IS NOT NULL AND vector_dims(embedding) = $3${where.sql}
       ORDER BY embedding <=> $1::vector, id COLLATE "C" LIMIT $2`,
      [toVectorLiteral(vector), limit, vector.length, ...where.params],
    );
    return rows.map((r) => ({ chunk: toChunk(r), score: Number(r.score) }));
  }

  async getChunks(ids: string[]): Promise<Chunk[]> {
    if (!ids.length) return [];
    const { rows } = await (
      await this.db()
    ).query<ChunkRow>(`SELECT ${CHUNK_COLUMNS} FROM rag_chunks WHERE id = ANY($1)`, [ids]);
    const byId = new Map(rows.map((r) => [r.id, toChunk(r)]));
    return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  }

  async counts(): Promise<StoreCounts> {
    const { rows } = await (
      await this.db()
    ).query<{ documents: string; chunks: string; vectors: string }>(
      `SELECT (SELECT count(*) FROM rag_documents) AS documents,
              (SELECT count(*) FROM rag_chunks) AS chunks,
              (SELECT count(*) FROM rag_chunks WHERE embedding IS NOT NULL) AS vectors`,
    );
    const r = rows[0]!;
    return { documents: Number(r.documents), chunks: Number(r.chunks), vectors: Number(r.vectors) };
  }

  async clear(): Promise<void> {
    await (await this.db()).query('TRUNCATE rag_chunks, rag_documents, rag_meta');
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
