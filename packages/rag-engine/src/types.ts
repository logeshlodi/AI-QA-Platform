// The shapes that flow through the pipeline: a source produces documents, a chunker splits a document
// into chunks, an embedder turns chunks into vectors, and a store keeps both for search.

/**
 * How far a chunk's text can be trusted. Docs and code written in this repository are `trusted`;
 * error messages from test runs (which quote demo sites' pages) and anything a person typed are
 * `untrusted`. Both reach a model as quoted data, never as instructions (ADR 0014); the label lets a
 * prompt say so, and lets a caller leave untrusted text out.
 */
export type Trust = 'trusted' | 'untrusted';

/** How a document is split: Markdown at headings, TypeScript by symbol, JSONL by line, a record whole. */
export type DocumentKind = 'markdown' | 'typescript' | 'jsonl' | 'record';

/** One unit of knowledge to index: a file, or one record (an interview question, a past failure). */
export interface SourceDocument {
  /**
   * Stable identity: a repository-relative path with `/` for files ("docs/faq.md"), or a scheme and
   * key for records ("run-history:ui/login.spec.ts:12"). Citations point here.
   */
  path: string;
  /** The source that produced it ("docs", "adr", "code", "run-history" …): a search filter. */
  source: string;
  kind: DocumentKind;
  text: string;
  trust: Trust;
  /**
   * The day the document last changed, as YYYY-MM-DD: a file's modification date on this disk, or a
   * record's own date (when a failure was last seen, when a decision was made). A date filter needs
   * it; documents without one are left out of a dated search.
   */
  date?: string;
  /**
   * Set when a loader converted the file to Markdown (a PDF, a Word document, an HTML page). Line
   * numbers in the converted text are not lines of the file, so its chunks carry none; the heading
   * ("Page 3", a section title) says where to look instead.
   */
  from?: 'pdf' | 'docx' | 'html';
}

/** A piece of a document small enough to embed and to quote. */
export interface Chunk {
  /** `<path>#<index>`: unique in an index, and stable while the document does not change. */
  id: string;
  path: string;
  source: string;
  /** Where in the document: a heading path ("Troubleshooting > AI features") or a symbol name. */
  heading: string;
  text: string;
  /** Short hash of path, heading and text: an unchanged chunk keeps its vector on re-index. */
  hash: string;
  trust: Trust;
  /** 1-based first line in the file, when the chunk came from a file. */
  line?: number;
  /** The document's kind, for a filter. Absent on chunks indexed before Phase 11 (re-index to add it). */
  kind?: DocumentKind;
  /** The document's date (YYYY-MM-DD), for a filter, when it has one. */
  date?: string;
}

/** A chunk with its embedding, as the store keeps it. `vector` is absent in a keyword-only index. */
export interface StoredChunk extends Chunk {
  vector?: Float32Array;
}

/** What the index was built with. Vectors from two models are never mixed in one index. */
export interface IndexMeta {
  /** Embedding model name, or "none" for a keyword-only index (AI off, or Ollama not running). */
  model: string;
  dims: number;
  chunkSize: number;
  builtAt: string;
}

/**
 * Restricts a search. Every field narrows it; an empty filter lets everything through. Dates are
 * YYYY-MM-DD and inclusive, so `since` and `until` on the same day mean that one day.
 */
export interface SearchFilter {
  sources?: string[];
  trustedOnly?: boolean;
  /** Only chunks of these kinds: markdown, typescript, jsonl or record. */
  kinds?: DocumentKind[];
  /** Only chunks dated on or after this day. A chunk without a date is left out. */
  since?: string;
  /** Only chunks dated on or before this day. A chunk without a date is left out. */
  until?: string;
}

/** One search result: the chunk and its score in that search (BM25 or cosine; higher is better). */
export interface Hit {
  chunk: Chunk;
  score: number;
}
