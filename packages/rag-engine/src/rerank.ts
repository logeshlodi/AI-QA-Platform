// The opt-in reranker (Phase 11, A5): a cross-encoder reads the question and each candidate passage
// together and scores how well the passage answers it, then the candidates are put in that order.
//
// Why: search ranks by words in common (BM25) and by how close two vectors are, each made without
// seeing the other text. A cross-encoder sees both at once, so it can tell "how do I retry a flaky
// test" from "why retries hide flaky tests". It is slower, so it only reorders the few candidates the
// search already found. Off by default: the Phase 10 defaults were measured, and the reranker is
// kept on only where `pnpm rag:eval` shows a gain on the laptop.
import path from 'node:path';
import { RAG_DIR } from './config';
import type { Hit } from './types';

/** Scores passages against a query; a higher score means a better answer. One score per passage. */
export interface Reranker {
  /** The model's name, for the eval's environment and the person's screen. */
  readonly label: string;
  score(query: string, passages: readonly string[]): Promise<number[]>;
}

export const RERANK_MODES = ['none', 'model'] as const;
export type RerankMode = (typeof RERANK_MODES)[number];

/** A cross-encoder reads at most 512 tokens; this many characters is roughly that, and keeps it fast. */
export const MAX_PASSAGE_CHARS = 2000;

/** Where downloaded models are kept: inside `.aiqa/`, which git ignores. */
export const RERANK_MODEL_DIR = path.join(RAG_DIR, 'models');

/** What a passage looks like to the reranker: where it is, then its text, cut to the model's input. */
export function passageText(hit: Hit): string {
  const { chunk } = hit;
  const where = chunk.heading ? `${chunk.path} > ${chunk.heading}` : chunk.path;
  return `${where}\n${chunk.text}`.slice(0, MAX_PASSAGE_CHARS);
}

export interface RerankResult {
  hits: Hit[];
  /** The reranker's label when it reordered the hits. */
  reranked?: string;
  /** Why the search order was kept instead, when the reranker failed. */
  error?: string;
}

/**
 * Puts the hits in the reranker's order and keeps the first `topK`. Each hit's score becomes the
 * reranker's. When the reranker throws or answers with the wrong number of scores, the search's own
 * order is kept and the reason given: a reranker that fails must not lose the search's answer.
 */
export async function rerankHits(
  query: string,
  hits: readonly Hit[],
  reranker: Reranker,
  topK: number,
): Promise<RerankResult> {
  if (!hits.length) return { hits: [], reranked: reranker.label };
  try {
    const scores = await reranker.score(query, hits.map(passageText));
    if (scores.length !== hits.length || scores.some((s) => !Number.isFinite(s))) {
      throw new Error(`expected ${hits.length} scores, got ${scores.length}`);
    }
    // Sorting the positions keeps equal scores in the search's order, so ties never shuffle.
    const order = hits.map((_, i) => i).sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0) || a - b);
    return {
      hits: order.slice(0, topK).map((i) => ({ chunk: (hits[i] as Hit).chunk, score: scores[i] ?? 0 })),
      reranked: reranker.label,
    };
  } catch (error) {
    return {
      hits: hits.slice(0, topK),
      error: `reranker ${reranker.label} failed, so the search order is kept: ${(error as Error).message}`,
    };
  }
}

/**
 * A reranker that counts the query's words in each passage. Not a model: the unit tests and the
 * fake-model runs use it to check the wiring without downloading anything.
 */
export const wordOverlapReranker: Reranker = {
  label: 'word overlap',
  async score(query, passages) {
    const words = [...new Set(query.toLowerCase().match(/\w+/g) ?? [])];
    return passages.map((passage) => {
      const text = passage.toLowerCase();
      return words.length ? words.filter((w) => text.includes(w)).length / words.length : 0;
    });
  },
};

/** The parts of Transformers.js the reranker uses, so the rest of the code does not depend on its types. */
interface TransformersLike {
  env: { cacheDir: string | null; allowRemoteModels: boolean };
  AutoTokenizer: { from_pretrained(model: string): Promise<TokenizerLike> };
  AutoModelForSequenceClassification: {
    from_pretrained(model: string, options: { dtype: string }): Promise<ModelLike>;
  };
}
type TokenizerLike = (
  text: string[],
  options: { text_pair: string[]; padding: boolean; truncation: boolean; max_length: number },
) => unknown;
type ModelLike = (inputs: unknown) => Promise<{ logits: { data: ArrayLike<number>; dims: number[] } }>;

export interface TransformersRerankerOptions {
  /** A cross-encoder on the Hugging Face hub in ONNX form, such as Xenova/bge-reranker-base. */
  model: string;
  /** Where the model is kept once downloaded; `.aiqa/rag/models` by default. */
  cacheDir?: string;
  /** Only use a model already in the cache: for runs that must not download. */
  offline?: boolean;
  /** For tests: where Transformers.js comes from. Loaded only on the first score. */
  load?: () => Promise<TransformersLike>;
}

/**
 * A cross-encoder run on the CPU by Transformers.js. Nothing is loaded or downloaded until the
 * first score, so having the option costs nothing when it is off. The quantized model (q8) is used:
 * a quarter of the size, and fast enough on a laptop for twenty passages.
 */
export function transformersReranker(options: TransformersRerankerOptions): Reranker {
  const load =
    options.load ?? (async () => (await import('@huggingface/transformers')) as unknown as TransformersLike);
  let ready: Promise<{ tokenizer: TokenizerLike; model: ModelLike }> | undefined;
  const prepare = () =>
    (ready ??= (async () => {
      const transformers = await load();
      transformers.env.cacheDir = options.cacheDir ?? RERANK_MODEL_DIR;
      transformers.env.allowRemoteModels = !options.offline;
      const tokenizer = await transformers.AutoTokenizer.from_pretrained(options.model);
      const model = await transformers.AutoModelForSequenceClassification.from_pretrained(options.model, {
        dtype: 'q8',
      });
      return { tokenizer, model };
    })());
  return {
    label: options.model,
    async score(query, passages) {
      const { tokenizer, model } = await prepare();
      const inputs = tokenizer(
        passages.map(() => query),
        { text_pair: [...passages], padding: true, truncation: true, max_length: 512 },
      );
      const { logits } = await model(inputs);
      // One logit per pair: the model's relevance score. A model with more labels is the wrong kind.
      if (logits.dims.at(-1) !== 1)
        throw new Error(`${options.model} is not a reranker (one score per pair)`);
      return Array.from(logits.data, Number);
    },
  };
}

/** The reranker for a mode, or undefined for `none`. */
export function chooseReranker(mode: RerankMode, model: string): Reranker | undefined {
  return mode === 'model' ? transformersReranker({ model }) : undefined;
}
