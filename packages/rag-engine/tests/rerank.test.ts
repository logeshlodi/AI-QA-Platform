// The opt-in reranker (Phase 11, A5): reordering, keeping the search order when it fails, the wiring
// into multi-query search, and the Transformers.js reranker with a fake library (no download).
import { describe, expect, it, vi } from 'vitest';
import {
  chooseReranker,
  indexDocuments,
  MAX_PASSAGE_CHARS,
  MemoryVectorStore,
  multiQuerySearch,
  NoEmbedder,
  passageText,
  rerankHits,
  transformersReranker,
  wordOverlapReranker,
  type Hit,
  type Reranker,
  type SourceDocument,
} from '@aiqa/rag-engine';

const hit = (id: string, text: string, score = 1): Hit => ({
  chunk: { id, path: `docs/${id}.md`, source: 'docs', heading: id, text, hash: id, trust: 'trusted' },
  score,
});

/** A reranker that gives the scores a test scripts, and records what it read. */
function scripted(scores: number[] | (() => number[])): Reranker & { seen: string[][] } {
  const seen: string[][] = [];
  return {
    label: 'scripted',
    seen,
    async score(_query, passages) {
      seen.push([...passages]);
      return typeof scores === 'function' ? scores() : scores;
    },
  };
}

describe('reranking hits', () => {
  it('puts the hits in the reranker order, keeps topK and uses its scores', async () => {
    const hits = [hit('a', 'first'), hit('b', 'second'), hit('c', 'third')];
    const result = await rerankHits('q', hits, scripted([0.1, 0.9, 0.5]), 2);
    expect(result.hits.map((h) => h.chunk.id)).toEqual(['b', 'c']);
    expect(result.hits.map((h) => h.score)).toEqual([0.9, 0.5]);
    expect(result.reranked).toBe('scripted');
  });

  it('keeps the search order for equal scores', async () => {
    const hits = [hit('a', 'x'), hit('b', 'y'), hit('c', 'z')];
    const result = await rerankHits('q', hits, scripted([1, 1, 1]), 3);
    expect(result.hits.map((h) => h.chunk.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps the search order and says why when the reranker fails or miscounts', async () => {
    const hits = [hit('a', 'x'), hit('b', 'y')];
    const broken: Reranker = {
      label: 'broken',
      score: async () => {
        throw new Error('no model');
      },
    };
    for (const reranker of [broken, scripted([1]), scripted([1, Number.NaN])]) {
      const result = await rerankHits('q', hits, reranker, 1);
      expect(result.hits.map((h) => h.chunk.id)).toEqual(['a']);
      expect(result.reranked).toBeUndefined();
      expect(result.error).toMatch(/search order is kept/);
    }
  });

  it('shows the reranker where a passage is, and cuts long text to the model input', () => {
    expect(passageText(hit('a', 'body'))).toBe('docs/a.md > a\nbody');
    expect(passageText(hit('a', 'x'.repeat(5000)))).toHaveLength(MAX_PASSAGE_CHARS);
  });

  it('is off unless the model mode is chosen', () => {
    expect(chooseReranker('none', 'any')).toBeUndefined();
    expect(chooseReranker('model', 'Xenova/bge-reranker-base')?.label).toBe('Xenova/bge-reranker-base');
  });
});

const doc = (p: string, text: string): SourceDocument => ({
  path: p,
  source: 'docs',
  kind: 'markdown',
  text,
  trust: 'trusted',
});

async function keywordIndex() {
  const store = new MemoryVectorStore();
  const embedder = new NoEmbedder();
  await indexDocuments({
    store,
    embedder,
    documents: [
      doc('docs/retry.md', '# Retry\n\nRetry a test once; retries are counted per test.'),
      doc('docs/flaky.md', '# Flaky tests\n\nA flaky test is quarantined; a retry hides it.'),
      doc('docs/other.md', '# Other\n\nNothing about it here.'),
    ],
  });
  return { store, embedder };
}

describe('multi-query search with a reranker', () => {
  it('reranks the wide candidate list, then cuts it to topK', async () => {
    const { store, embedder } = await keywordIndex();
    const plain = await multiQuerySearch({ store, embedder, query: 'retry test', topK: 1 });
    // The reranker sees every candidate, not just the one that would have been kept.
    const reranker = scripted(() => [0, 5]);
    const result = await multiQuerySearch({ store, embedder, query: 'retry test', topK: 1, reranker });
    expect(reranker.seen[0]).toHaveLength(2);
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0]?.chunk.path).not.toBe(plain.hits[0]?.chunk.path);
    expect(result.reranked).toBe('scripted');
  });

  it('is the plain search, with the reason, when the reranker fails', async () => {
    const { store, embedder } = await keywordIndex();
    const plain = await multiQuerySearch({ store, embedder, query: 'retry test', topK: 2 });
    const result = await multiQuerySearch({
      store,
      embedder,
      query: 'retry test',
      topK: 2,
      reranker: scripted([1]),
    });
    expect(result.hits).toEqual(plain.hits);
    expect(result.rerankError).toMatch(/expected 2 scores/);
  });

  it('ranks by the words the passage shares with the question, with the word-overlap reranker', async () => {
    const { store, embedder } = await keywordIndex();
    const result = await multiQuerySearch({
      store,
      embedder,
      query: 'flaky quarantined',
      topK: 1,
      reranker: wordOverlapReranker,
    });
    expect(result.hits[0]?.chunk.path).toBe('docs/flaky.md');
  });
});

describe('the Transformers.js reranker', () => {
  /** A stand-in for the library: one logit per pair, the length of the passage. */
  function fakeLibrary(dims = 1) {
    const env = { cacheDir: null as string | null, allowRemoteModels: true };
    const loaded: string[] = [];
    const tokenizer = (text: string[], options: { text_pair: string[] }) => ({
      text,
      pairs: options.text_pair,
    });
    const model = async (inputs: unknown) => {
      const { pairs } = inputs as { pairs: string[] };
      return { logits: { data: Float32Array.from(pairs.map((p) => p.length)), dims: [pairs.length, dims] } };
    };
    return {
      env,
      loaded,
      library: {
        env,
        AutoTokenizer: {
          from_pretrained: async (name: string) => {
            loaded.push(`tokenizer ${name}`);
            return tokenizer;
          },
        },
        AutoModelForSequenceClassification: {
          from_pretrained: async (name: string, options: { dtype: string }) => {
            loaded.push(`model ${name} ${options.dtype}`);
            return model;
          },
        },
      },
    };
  }

  it('loads nothing until the first score, then once, quantized, into the cache it is given', async () => {
    const fake = fakeLibrary();
    const load = vi.fn(async () => fake.library);
    const reranker = transformersReranker({ model: 'm', cacheDir: '/cache', offline: true, load });
    expect(load).not.toHaveBeenCalled();
    expect(await reranker.score('q', ['ab', 'abcd'])).toEqual([2, 4]);
    await reranker.score('q', ['a']);
    expect(load).toHaveBeenCalledTimes(1);
    expect(fake.loaded).toEqual(['tokenizer m', 'model m q8']);
    expect(fake.env).toEqual({ cacheDir: '/cache', allowRemoteModels: false });
  });

  it('refuses a model that is not a reranker', async () => {
    const fake = fakeLibrary(3);
    const reranker = transformersReranker({ model: 'classifier', load: async () => fake.library });
    await expect(reranker.score('q', ['a'])).rejects.toThrow(/not a reranker/);
  });
});
