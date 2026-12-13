// Hybrid search: BM25 over the text and cosine over the vectors, merged by reciprocal rank fusion.
//
// Why both: keyword search wins on exact names (an ADR number, a locator key, an error string) and
// vectors win on meaning ("why do we not use Testcontainers" finds ADR 0005 with no shared words).
// RRF merges two ranked lists without having to make BM25 scores and cosine scores comparable.
import type { EmbeddingProvider } from './embed/provider';
import type { VectorStore } from './store/store';
import type { Hit, SearchFilter } from './types';

/** The constant from the RRF paper (Cormack et al., 2009): damps the weight of the very top ranks. */
export const RRF_K = 60;

/** Merges ranked id lists: each id scores the sum of 1 / (k + rank) over the lists it appears in. */
export function rrf(lists: readonly (readonly string[])[], k = RRF_K): { id: string; score: number }[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1)));
  }
  return [...scores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}

export type SearchMode = 'hybrid' | 'keyword';

export interface SearchOptions {
  store: VectorStore;
  embedder: EmbeddingProvider;
  query: string;
  topK?: number;
  filter?: SearchFilter;
  /** How many each search contributes before merging. More gives RRF more to agree on. */
  candidates?: number;
}

export interface SearchResult {
  hits: Hit[];
  mode: SearchMode;
  /** Why the search fell back to keywords, when it did. */
  note?: string;
  /** Cosine similarity of the best vector match (hybrid only): how close the nearest chunk is at all. */
  topSimilarity?: number;
}

/**
 * Searches the index. Hybrid when the index has vectors from the same model as the embedder;
 * keyword-only otherwise, with a note that says why, so a caller can tell the person.
 */
export async function search(options: SearchOptions): Promise<SearchResult> {
  const { store, embedder, query, filter } = options;
  const topK = options.topK ?? 6;
  const candidates = Math.max(options.candidates ?? 20, topK);
  const meta = await store.getMeta();
  const keyword = await store.keywordSearch(query, candidates, filter);

  let note: string | undefined;
  if (!meta) note = 'there is no index yet: run pnpm aiqa rag index';
  else if (meta.model === 'none') note = 'the index is keyword-only';
  else if (embedder.model === 'none') note = `no embedding model is available (the index uses ${meta.model})`;
  else if (meta.model !== embedder.model) note = `the index uses ${meta.model}, not ${embedder.model}`;
  if (note) return { hits: keyword.slice(0, topK), mode: 'keyword', note };

  const [vector] = await embedder.embed([query], 'query');
  const semantic = await store.vectorSearch(vector as Float32Array, candidates, filter);
  const byId = new Map([...keyword, ...semantic].map((h) => [h.chunk.id, h.chunk]));
  const merged = rrf([keyword.map((h) => h.chunk.id), semantic.map((h) => h.chunk.id)]).slice(0, topK);
  return {
    mode: 'hybrid',
    ...(semantic[0] ? { topSimilarity: semantic[0].score } : {}),
    hits: merged.map(({ id, score }) => ({ chunk: byId.get(id) as Hit['chunk'], score })),
  };
}
