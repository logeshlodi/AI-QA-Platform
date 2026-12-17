// The index behind one interface, so the same pipeline and the same contract tests run on Node's
// SQLite (the default), in memory (unit tests) and on pgvector (the Docker stack), as ADR 0006 does
// for the run history. Methods are async because a database store is.
import type { Chunk, Hit, IndexMeta, SearchFilter, StoredChunk } from '../types';
import { tokenize } from '../embed/fake';

/** What the store remembers about each indexed document, to tell a changed one from an unchanged one. */
export interface DocumentRecord {
  path: string;
  source: string;
  /** Content hash of the whole document when it was indexed. */
  hash: string;
  chunks: number;
}

export interface StoreCounts {
  documents: number;
  chunks: number;
  /** Chunks with an embedding: equals `chunks` in a full index, 0 in a keyword-only one. */
  vectors: number;
}

export interface VectorStore {
  readonly kind: 'sqlite' | 'memory' | 'pgvector';
  /** Where the index is, for messages: a file path, "memory", or a database name. */
  readonly location: string;
  getMeta(): Promise<IndexMeta | undefined>;
  setMeta(meta: IndexMeta): Promise<void>;
  listDocuments(): Promise<DocumentRecord[]>;
  /** Replaces every chunk of a document in one step: a reader never sees half a document. */
  replaceDocument(doc: DocumentRecord, chunks: StoredChunk[]): Promise<void>;
  removeDocument(path: string): Promise<void>;
  /** Vectors already stored for these chunk hashes, so unchanged chunks are not embedded again. */
  vectorsByHash(hashes: string[]): Promise<Map<string, Float32Array>>;
  /** Full-text search (BM25): best first. An empty or stop-word-only query finds nothing. */
  keywordSearch(query: string, limit: number, filter?: SearchFilter): Promise<Hit[]>;
  /** Nearest chunks by cosine similarity: best first. Chunks without a vector are skipped. */
  vectorSearch(vector: Float32Array, limit: number, filter?: SearchFilter): Promise<Hit[]>;
  /** Chunks by id, in the order asked; unknown ids are left out. */
  getChunks(ids: string[]): Promise<Chunk[]>;
  counts(): Promise<StoreCounts>;
  /** Deletes everything, meta included: for a rebuild with another model. */
  clear(): Promise<void>;
  close(): Promise<void>;
}

/** Words that carry no meaning for search. Kept short: testers search for words like "not" and "if". */
const STOP_WORDS = new Set(
  'a an and are as at be by can do does did for from has have how i in into is it its me my of on or our should so that the their them then there these this to was we were what when where which who why will with you your'.split(
    ' ',
  ),
);

/** The search terms of a query: lower-case words, stop words and one-letter words dropped, unique. */
export function queryTerms(query: string): string[] {
  return [...new Set(tokenize(query).filter((w) => w.length > 1 && !STOP_WORDS.has(w)))];
}

/**
 * An FTS5 MATCH expression for a question: each term quoted, so characters FTS5 treats as syntax
 * (`-`, `:`, `*`, `"`) in a word cannot change the query, and joined by OR, so a chunk need not
 * contain every word. BM25 still ranks chunks with more of the words first.
 */
export function toFtsQuery(query: string): string {
  return queryTerms(query)
    .map((t) => `"${t}"`)
    .join(' OR ');
}

/** Whether a chunk passes a filter. The SQL stores apply the same rules in their WHERE clauses. */
export function matchesFilter(chunk: Chunk, filter: SearchFilter = {}): boolean {
  if (filter.trustedOnly && chunk.trust !== 'trusted') return false;
  if (filter.sources && filter.sources.length > 0 && !filter.sources.includes(chunk.source)) return false;
  if (filter.kinds && filter.kinds.length > 0 && !(chunk.kind && filter.kinds.includes(chunk.kind)))
    return false;
  // YYYY-MM-DD strings sort as dates do, so a string comparison is a date comparison.
  if (filter.since && !(chunk.date && chunk.date >= filter.since)) return false;
  if (filter.until && !(chunk.date && chunk.date <= filter.until)) return false;
  return true;
}

/** A chunk without its vector, as search results return it. */
export function withoutVector(chunk: StoredChunk): Chunk {
  const rest: StoredChunk = { ...chunk };
  delete rest.vector;
  return rest;
}
