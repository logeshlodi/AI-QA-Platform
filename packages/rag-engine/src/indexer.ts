// Builds and refreshes the index. Re-indexing is incremental twice over:
//
// 1. A document whose content hash has not changed is skipped entirely.
// 2. In a changed document, a chunk whose hash is already in the store keeps its stored vector, so
//    editing one paragraph of a guide embeds one chunk, not the whole guide.
//
// That keeps a re-index after a small edit to seconds on the laptop's CPU (R1 gate: under 30 s).
import { chunkDocument, embeddingText } from './chunk';
import { DECISIONS_FILE, KNOWLEDGE_DIR, REPO_ROOT } from './config';
import type { EmbeddingProvider } from './embed/provider';
import { contentHash } from './hash';
import { readFileDocuments, type SkippedFile } from './sources/files';
import { readKnowledgeDocuments, type KnowledgeSourceName } from './sources/knowledge';
import { interviewDocuments, readDecisionDocuments, readRunFailureDocuments } from './sources/records';
import type { DocumentRecord, VectorStore } from './store/store';
import type { Chunk, SourceDocument, StoredChunk } from './types';

export interface CollectOptions {
  root?: string;
  /** Past failures from the run history (untrusted text). Default true. */
  runHistory?: boolean;
  /** People's decisions on agent output (untrusted text). Default true. */
  decisions?: boolean;
  /** Where the decisions log is; defaults to the repository's. */
  decisionsFile?: string;
  /** Where the run history is; defaults to the repository's. */
  historyDir?: string;
  /** Told about each allowed file that could not be read (a broken PDF, a file over 20 MB). */
  onSkip?: (skipped: SkippedFile) => void;
  /**
   * The tracker sources to read from the sync folder (RAG_SOURCES). None by default, so the index
   * the evaluation measures is the same until someone names one.
   */
  knowledge?: readonly KnowledgeSourceName[];
  /** Where `aiqa rag sync` wrote them; defaults to the repository's. */
  knowledgeDir?: string;
}

/** Every document the default sources produce. */
export async function collectDocuments(options: CollectOptions = {}): Promise<SourceDocument[]> {
  const files = await readFileDocuments(options.root ?? REPO_ROOT, undefined, options.onSkip);
  const docs = [...files, ...interviewDocuments()];
  if (options.runHistory !== false) docs.push(...readRunFailureDocuments(options.historyDir));
  if (options.decisions !== false)
    docs.push(...readDecisionDocuments(options.decisionsFile ?? DECISIONS_FILE));
  if (options.knowledge?.length)
    docs.push(
      ...readKnowledgeDocuments(options.knowledgeDir ?? KNOWLEDGE_DIR, options.knowledge, options.onSkip),
    );
  return docs;
}

/**
 * The hash that decides whether a document changed. The date is part of it, so a document whose
 * date moved is written again with the new date (its chunks keep their vectors). Adding the date
 * also changed every hash once, in Phase 11, which is how an older index gains each chunk's kind
 * and date on its next `rag index` without embedding anything again.
 */
export function documentHash(doc: SourceDocument): string {
  return contentHash(doc.source, doc.kind, doc.trust, doc.date ?? '', doc.text);
}

export interface IndexOptions {
  store: VectorStore;
  embedder: EmbeddingProvider;
  documents: SourceDocument[];
  chunkSize?: number;
  /** Start from an empty index (needed to change the embedding model). */
  rebuild?: boolean;
  /** Texts per embedding call; progress is reported after each. */
  batchSize?: number;
  onProgress?: (message: string) => void;
  /** Injected in tests so the report's date is stable. */
  now?: () => Date;
}

export interface IndexReport {
  model: string;
  rebuilt: boolean;
  documents: { added: number; changed: number; removed: number; unchanged: number };
  chunks: { total: number; embedded: number; reused: number };
  seconds: number;
}

/** Plans what to do: which documents are new, changed, gone or untouched. */
export function planIndex(
  documents: SourceDocument[],
  existing: DocumentRecord[],
  forceAll = false,
): { added: SourceDocument[]; changed: SourceDocument[]; removed: string[]; unchanged: number } {
  const known = new Map(existing.map((d) => [d.path, d]));
  const seen = new Set<string>();
  const added: SourceDocument[] = [];
  const changed: SourceDocument[] = [];
  let unchanged = 0;
  for (const doc of documents) {
    if (seen.has(doc.path))
      throw new Error(`Two documents share the path ${doc.path}: paths must be unique.`);
    seen.add(doc.path);
    const before = known.get(doc.path);
    if (!before) added.push(doc);
    else if (forceAll || before.hash !== documentHash(doc)) changed.push(doc);
    else unchanged++;
  }
  const removed = existing.filter((d) => !seen.has(d.path)).map((d) => d.path);
  return { added, changed, removed, unchanged };
}

export async function indexDocuments(options: IndexOptions): Promise<IndexReport> {
  const started = performance.now();
  const { store, embedder } = options;
  const chunkSize = options.chunkSize ?? 1500;
  const batchSize = options.batchSize ?? 32;
  const progress = options.onProgress ?? (() => {});

  let meta = await store.getMeta();
  let rebuilt = false;
  if (options.rebuild) {
    await store.clear();
    meta = undefined;
    rebuilt = true;
  } else if (meta && meta.model !== embedder.model) {
    // A keyword-only index gains vectors when a model becomes available: that is an upgrade, not a
    // mix. Any other change of model would mix two vector spaces, which cosine cannot compare.
    if (embedder.model === 'none') {
      // Usually Ollama is simply not running: say so, rather than suggest throwing the vectors away.
      throw new Error(
        `The index was built with ${meta.model}, and no embedding model is available now. Start Ollama (ollama serve) and run again, or re-run with --rebuild for a keyword-only index.`,
      );
    }
    if (meta.model !== 'none') {
      throw new Error(
        `The index was built with ${meta.model}; this run uses ${embedder.model}. Vectors from two models cannot be mixed: re-run with --rebuild.`,
      );
    }
    progress(`The index was keyword-only; adding vectors from ${embedder.model} to every chunk.`);
    await store.clear();
    meta = undefined;
    rebuilt = true;
  }
  // A new chunk size moves every boundary: re-chunk everything, still reusing vectors by hash.
  const forceAll = meta !== undefined && meta.chunkSize !== chunkSize;

  const plan = planIndex(options.documents, await store.listDocuments(), forceAll);
  const toWrite = [...plan.added, ...plan.changed];
  const chunked = toWrite.map((doc) => ({ doc, chunks: chunkDocument(doc, chunkSize) }));
  const allChunks: Chunk[] = chunked.flatMap((c) => c.chunks);

  const keywordOnly = embedder.model === 'none';
  const vectors = keywordOnly
    ? new Map<string, Float32Array>()
    : await store.vectorsByHash(allChunks.map((c) => c.hash));
  const reused = vectors.size;
  const missing = keywordOnly ? [] : allChunks.filter((c) => !vectors.has(c.hash));
  // The same chunk text can appear twice (a heading repeated in two copies of a doc): embed it once.
  const unique = [...new Map(missing.map((c) => [c.hash, c])).values()];
  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    const embedded = await embedder.embed(batch.map(embeddingText), 'document');
    batch.forEach((chunk, j) => vectors.set(chunk.hash, embedded[j] as Float32Array));
    progress(
      `Embedded ${Math.min(i + batchSize, unique.length)} of ${unique.length} chunks with ${embedder.model}`,
    );
  }

  for (const { doc, chunks } of chunked) {
    const stored: StoredChunk[] = chunks.map((c) => {
      const vector = vectors.get(c.hash);
      return vector ? { ...c, vector } : c;
    });
    await store.replaceDocument(
      { path: doc.path, source: doc.source, hash: documentHash(doc), chunks: chunks.length },
      stored,
    );
  }
  for (const path of plan.removed) await store.removeDocument(path);

  const firstVector = vectors.values().next().value as Float32Array | undefined;
  await store.setMeta({
    model: embedder.model,
    dims: firstVector?.length ?? meta?.dims ?? 0,
    chunkSize,
    builtAt: (options.now ?? (() => new Date()))().toISOString(),
  });

  const counts = await store.counts();
  return {
    model: embedder.model,
    rebuilt,
    documents: {
      added: plan.added.length,
      changed: plan.changed.length,
      removed: plan.removed.length,
      unchanged: plan.unchanged,
    },
    chunks: { total: counts.chunks, embedded: unique.length, reused },
    seconds: Number(((performance.now() - started) / 1000).toFixed(2)),
  };
}

export interface IndexStatus {
  location: string;
  model: string | undefined;
  dims: number;
  chunkSize: number | undefined;
  builtAt: string | undefined;
  counts: { documents: number; chunks: number; vectors: number };
  /** Documents the index does not have yet, has an older version of, or still has after deletion. */
  stale: { added: string[]; changed: string[]; removed: string[] };
  upToDate: boolean;
}

/** Compares the index with the documents as they are now, without changing anything. */
export async function indexStatus(store: VectorStore, documents: SourceDocument[]): Promise<IndexStatus> {
  const meta = await store.getMeta();
  const plan = planIndex(documents, await store.listDocuments());
  const stale = {
    added: plan.added.map((d) => d.path),
    changed: plan.changed.map((d) => d.path),
    removed: plan.removed,
  };
  return {
    location: store.location,
    model: meta?.model,
    dims: meta?.dims ?? 0,
    chunkSize: meta?.chunkSize,
    builtAt: meta?.builtAt,
    counts: await store.counts(),
    stale,
    upToDate: meta !== undefined && stale.added.length + stale.changed.length + stale.removed.length === 0,
  };
}
