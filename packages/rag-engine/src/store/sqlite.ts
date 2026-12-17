// The default index: one file on Node's built-in SQLite (ADR 0006: no native build step).
//
// - `chunks` holds each chunk and its embedding as a Float32 blob.
// - `chunks_fts` is an FTS5 full-text index over heading and text, for BM25 keyword search.
// - Vector search loads the vectors once and scores cosine in TypeScript. For a few thousand chunks
//   that takes milliseconds; a vector extension (sqlite-vec) would only pay off past ~50,000.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Chunk, DocumentKind, Hit, IndexMeta, SearchFilter, StoredChunk, Trust } from '../types';
import { cosine } from '../embed/provider';
import { matchesFilter, toFtsQuery, type DocumentRecord, type StoreCounts, type VectorStore } from './store';

// The part of node:sqlite this store uses; loaded with require() so a Node without it fails with a
// clear message here, not at import time for every user of the package.
interface Statement {
  run(...params: unknown[]): unknown;
  all(...params: unknown[]): Record<string, unknown>[];
  get(...params: unknown[]): Record<string, unknown> | undefined;
}
interface Database {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

export const RAG_SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS documents (
  path TEXT PRIMARY KEY, source TEXT NOT NULL, hash TEXT NOT NULL, chunks INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chunks (
  rowid INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, path TEXT NOT NULL, source TEXT NOT NULL,
  heading TEXT NOT NULL, text TEXT NOT NULL, hash TEXT NOT NULL, trust TEXT NOT NULL, line INTEGER,
  vector BLOB, kind TEXT, date TEXT
);
CREATE INDEX IF NOT EXISTS chunks_by_path ON chunks (path);
CREATE INDEX IF NOT EXISTS chunks_by_hash ON chunks (hash);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(heading, text, tokenize = 'porter unicode61');
`;

/**
 * Columns added after the first release, with their types. CREATE TABLE IF NOT EXISTS leaves an
 * older index's table as it was, so the store adds each missing column itself; old rows read as
 * NULL until the next `rag index` writes them again (see documentHash).
 */
const ADDED_CHUNK_COLUMNS: readonly (readonly [string, string])[] = [
  ['kind', 'TEXT'],
  ['date', 'TEXT'],
];

const CHUNK_COLUMNS = 'id, path, source, heading, text, hash, trust, line, kind, date';

/** FTS5 column weights for bm25(): a word in the heading counts twice as much as one in the text. */
const BM25 = 'bm25(chunks_fts, 2.0, 1.0)';

const toBlob = (v: Float32Array): Uint8Array => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
const fromBlob = (b: unknown): Float32Array | undefined => {
  if (!(b instanceof Uint8Array) || b.byteLength === 0) return undefined;
  // Copy into a fresh, aligned buffer: SQLite's buffer may not start on a 4-byte boundary.
  return new Float32Array(b.slice().buffer);
};

function rowToChunk(row: Record<string, unknown>): Chunk {
  return {
    id: String(row.id),
    path: String(row.path),
    source: String(row.source),
    heading: String(row.heading),
    text: String(row.text),
    hash: String(row.hash),
    trust: String(row.trust) as Trust,
    ...(typeof row.line === 'number' || typeof row.line === 'bigint' ? { line: Number(row.line) } : {}),
    ...(typeof row.kind === 'string' ? { kind: row.kind as DocumentKind } : {}),
    ...(typeof row.date === 'string' ? { date: row.date } : {}),
  };
}

/** WHERE clauses for a filter on the chunks table aliased `c`, the same rules as matchesFilter. */
function filterSql(filter: SearchFilter): { where: string[]; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  const anyOf = (column: string, values: readonly string[]): void => {
    where.push(`c.${column} IN (${values.map(() => '?').join(', ')})`);
    params.push(...values);
  };
  if (filter.trustedOnly) where.push("c.trust = 'trusted'");
  if (filter.sources && filter.sources.length > 0) anyOf('source', filter.sources);
  if (filter.kinds && filter.kinds.length > 0) anyOf('kind', filter.kinds);
  // A NULL date fails both comparisons, so undated chunks drop out of a dated search, as in memory.
  if (filter.since) {
    where.push('c.date >= ?');
    params.push(filter.since);
  }
  if (filter.until) {
    where.push('c.date <= ?');
    params.push(filter.until);
  }
  return { where, params };
}

export class SqliteVectorStore implements VectorStore {
  readonly kind = 'sqlite';
  private readonly db: Database;
  /** Vectors read once per change, for vector search. Dropped by every write. */
  private vectors: { chunk: Chunk; vector: Float32Array }[] | undefined;

  constructor(readonly location: string) {
    let sqlite: { DatabaseSync: new (file: string) => Database };
    try {
      sqlite = createRequire(__filename)('node:sqlite') as typeof sqlite;
    } catch (error) {
      throw new Error(
        `SqliteVectorStore needs node:sqlite (Node 22.22 or later); this is Node ${process.version}. Use RAG_STORE=memory to try without it.`,
        { cause: error },
      );
    }
    if (location !== ':memory:') fs.mkdirSync(path.dirname(location), { recursive: true });
    this.db = new sqlite.DatabaseSync(location);
    try {
      this.db.exec(RAG_SCHEMA);
      const have = new Set(
        this.db
          .prepare('PRAGMA table_info(chunks)')
          .all()
          .map((c) => String(c.name)),
      );
      for (const [column, type] of ADDED_CHUNK_COLUMNS)
        if (!have.has(column)) this.db.exec(`ALTER TABLE chunks ADD COLUMN ${column} ${type}`);
    } catch (error) {
      this.db.close();
      throw new Error(
        `SqliteVectorStore could not create its tables in ${location}: ${(error as Error).message}`,
        {
          cause: error,
        },
      );
    }
  }

  private transaction(work: () => void): void {
    this.db.exec('BEGIN');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    } finally {
      this.vectors = undefined;
    }
  }

  async getMeta(): Promise<IndexMeta | undefined> {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'index'").get();
    return row ? (JSON.parse(String(row.value)) as IndexMeta) : undefined;
  }

  async setMeta(meta: IndexMeta): Promise<void> {
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('index', ?)").run(JSON.stringify(meta));
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    return this.db
      .prepare('SELECT path, source, hash, chunks FROM documents ORDER BY path')
      .all()
      .map((r) => ({
        path: String(r.path),
        source: String(r.source),
        hash: String(r.hash),
        chunks: Number(r.chunks),
      }));
  }

  private deleteChunksOf(docPath: string): void {
    this.db
      .prepare('DELETE FROM chunks_fts WHERE rowid IN (SELECT rowid FROM chunks WHERE path = ?)')
      .run(docPath);
    this.db.prepare('DELETE FROM chunks WHERE path = ?').run(docPath);
  }

  async replaceDocument(doc: DocumentRecord, chunks: StoredChunk[]): Promise<void> {
    const insertChunk = this.db.prepare(
      'INSERT INTO chunks (id, path, source, heading, text, hash, trust, line, vector, kind, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING rowid',
    );
    const insertFts = this.db.prepare('INSERT INTO chunks_fts (rowid, heading, text) VALUES (?, ?, ?)');
    this.transaction(() => {
      this.deleteChunksOf(doc.path);
      for (const c of chunks) {
        const row = insertChunk.get(
          c.id,
          c.path,
          c.source,
          c.heading,
          c.text,
          c.hash,
          c.trust,
          c.line ?? null,
          c.vector && c.vector.length > 0 ? toBlob(c.vector) : null,
          c.kind ?? null,
          c.date ?? null,
        );
        insertFts.run(row?.rowid, c.heading, c.text);
      }
      this.db
        .prepare('INSERT OR REPLACE INTO documents (path, source, hash, chunks) VALUES (?, ?, ?, ?)')
        .run(doc.path, doc.source, doc.hash, doc.chunks);
    });
  }

  async removeDocument(docPath: string): Promise<void> {
    this.transaction(() => {
      this.deleteChunksOf(docPath);
      this.db.prepare('DELETE FROM documents WHERE path = ?').run(docPath);
    });
  }

  async vectorsByHash(hashes: string[]): Promise<Map<string, Float32Array>> {
    const found = new Map<string, Float32Array>();
    const select = this.db.prepare('SELECT vector FROM chunks WHERE hash = ? AND vector IS NOT NULL LIMIT 1');
    for (const hash of new Set(hashes)) {
      const vector = fromBlob(select.get(hash)?.vector);
      if (vector) found.set(hash, vector);
    }
    return found;
  }

  async keywordSearch(query: string, limit: number, filter: SearchFilter = {}): Promise<Hit[]> {
    const match = toFtsQuery(query);
    if (!match) return [];
    const filtered = filterSql(filter);
    const where = ['chunks_fts MATCH ?', ...filtered.where];
    const params: unknown[] = [match, ...filtered.params, limit];
    // bm25() is lower for a better match; its negation is the score, so higher is better everywhere.
    const rows = this.db
      .prepare(
        `SELECT ${CHUNK_COLUMNS.split(', ')
          .map((col) => `c.${col}`)
          .join(', ')}, -${BM25} AS score
         FROM chunks_fts JOIN chunks c ON c.rowid = chunks_fts.rowid
         WHERE ${where.join(' AND ')} ORDER BY ${BM25}, c.id LIMIT ?`,
      )
      .all(...params);
    return rows.map((r) => ({ chunk: rowToChunk(r), score: Number(r.score) }));
  }

  private loadVectors(): { chunk: Chunk; vector: Float32Array }[] {
    this.vectors ??= this.db
      .prepare(`SELECT ${CHUNK_COLUMNS}, vector FROM chunks WHERE vector IS NOT NULL`)
      .all()
      .flatMap((r) => {
        const vector = fromBlob(r.vector);
        return vector ? [{ chunk: rowToChunk(r), vector }] : [];
      });
    return this.vectors;
  }

  async vectorSearch(vector: Float32Array, limit: number, filter?: SearchFilter): Promise<Hit[]> {
    if (vector.length === 0) return [];
    return this.loadVectors()
      .filter((v) => v.vector.length === vector.length && matchesFilter(v.chunk, filter))
      .map((v) => ({ chunk: v.chunk, score: cosine(vector, v.vector) }))
      .sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id))
      .slice(0, limit);
  }

  async getChunks(ids: string[]): Promise<Chunk[]> {
    const select = this.db.prepare(`SELECT ${CHUNK_COLUMNS} FROM chunks WHERE id = ?`);
    return ids.flatMap((id) => {
      const row = select.get(id);
      return row ? [rowToChunk(row)] : [];
    });
  }

  async counts(): Promise<StoreCounts> {
    const row = this.db
      .prepare(
        'SELECT (SELECT COUNT(*) FROM documents) AS documents, COUNT(*) AS chunks, COUNT(vector) AS vectors FROM chunks',
      )
      .get();
    return {
      documents: Number(row?.documents ?? 0),
      chunks: Number(row?.chunks ?? 0),
      vectors: Number(row?.vectors ?? 0),
    };
  }

  async clear(): Promise<void> {
    this.transaction(() => {
      this.db.exec('DELETE FROM chunks_fts; DELETE FROM chunks; DELETE FROM documents; DELETE FROM meta;');
    });
  }

  async close(): Promise<void> {
    this.db.close();
  }
}
