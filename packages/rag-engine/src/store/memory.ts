// An index held in memory: for unit tests, and the reference the other stores are compared with in
// the contract tests. Keyword search is BM25 computed here, the same formula FTS5 uses.
import type { Chunk, Hit, IndexMeta, SearchFilter, StoredChunk } from '../types';
import { cosine } from '../embed/provider';
import { tokenize } from '../embed/fake';
import {
  matchesFilter,
  queryTerms,
  withoutVector,
  type DocumentRecord,
  type StoreCounts,
  type VectorStore,
} from './store';

/** BM25's usual constants: k1 limits how much repeating a word helps, b how much length is penalised. */
const K1 = 1.2;
const B = 0.75;

export class MemoryVectorStore implements VectorStore {
  readonly kind = 'memory';
  readonly location = 'memory';
  private meta: IndexMeta | undefined;
  private readonly documents = new Map<string, DocumentRecord>();
  private readonly chunks = new Map<string, StoredChunk[]>();

  async getMeta(): Promise<IndexMeta | undefined> {
    return this.meta;
  }

  async setMeta(meta: IndexMeta): Promise<void> {
    this.meta = { ...meta };
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    return [...this.documents.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  async replaceDocument(doc: DocumentRecord, chunks: StoredChunk[]): Promise<void> {
    this.documents.set(doc.path, { ...doc });
    this.chunks.set(
      doc.path,
      chunks.map((c) => ({ ...c })),
    );
  }

  async removeDocument(path: string): Promise<void> {
    this.documents.delete(path);
    this.chunks.delete(path);
  }

  private all(): StoredChunk[] {
    return [...this.chunks.values()].flat();
  }

  async vectorsByHash(hashes: string[]): Promise<Map<string, Float32Array>> {
    const wanted = new Set(hashes);
    const found = new Map<string, Float32Array>();
    for (const chunk of this.all()) {
      if (chunk.vector && chunk.vector.length > 0 && wanted.has(chunk.hash))
        found.set(chunk.hash, chunk.vector);
    }
    return found;
  }

  async keywordSearch(query: string, limit: number, filter?: SearchFilter): Promise<Hit[]> {
    const terms = queryTerms(query);
    if (terms.length === 0) return [];
    // The heading counts twice, as the SQLite store weights its heading column 2 to 1.
    const docs = this.all()
      .filter((c) => matchesFilter(c, filter))
      .map((chunk) => ({
        chunk,
        words: [...tokenize(chunk.heading), ...tokenize(chunk.heading), ...tokenize(chunk.text)],
      }));
    if (docs.length === 0) return [];
    const averageLength = docs.reduce((sum, d) => sum + d.words.length, 0) / docs.length;
    const df = new Map<string, number>();
    for (const term of terms) df.set(term, docs.filter((d) => d.words.includes(term)).length);

    const hits: Hit[] = [];
    for (const { chunk, words } of docs) {
      let score = 0;
      for (const term of terms) {
        const tf = words.filter((w) => w === term).length;
        if (tf === 0) continue;
        const n = df.get(term) ?? 0;
        const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
        score += (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * words.length) / averageLength));
      }
      if (score > 0) hits.push({ chunk: withoutVector(chunk), score });
    }
    return hits.sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id)).slice(0, limit);
  }

  async vectorSearch(vector: Float32Array, limit: number, filter?: SearchFilter): Promise<Hit[]> {
    return this.all()
      .filter(
        (c) => c.vector && c.vector.length === vector.length && vector.length > 0 && matchesFilter(c, filter),
      )
      .map((c) => ({ chunk: withoutVector(c), score: cosine(vector, c.vector as Float32Array) }))
      .sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id))
      .slice(0, limit);
  }

  async getChunks(ids: string[]): Promise<Chunk[]> {
    const byId = new Map(this.all().map((c) => [c.id, c]));
    return ids.flatMap((id) => {
      const chunk = byId.get(id);
      return chunk ? [withoutVector(chunk)] : [];
    });
  }

  async counts(): Promise<StoreCounts> {
    const all = this.all();
    return {
      documents: this.documents.size,
      chunks: all.length,
      vectors: all.filter((c) => c.vector && c.vector.length > 0).length,
    };
  }

  async clear(): Promise<void> {
    this.meta = undefined;
    this.documents.clear();
    this.chunks.clear();
  }

  async close(): Promise<void> {
    // Nothing to release: the index lives and dies with the process.
  }
}
