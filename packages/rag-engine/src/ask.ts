// `rag ask`: search, then a local model answers from the sources with citations, and every citation
// is checked against the sources it was given. An answer whose citations do not hold up is not shown
// as an answer: the person gets the sources instead (ADR 0004: never trusted as is).
import type { LlmProvider } from '@aiqa/ai-engine';
import { ASK_SYSTEM, buildAskPrompt, buildContext, type ContextSource } from './context';
import { search, type SearchOptions, type SearchResult } from './search';

export const NOT_IN_DOCS = 'The documents do not say.';

export interface CitationCheck {
  /** Source numbers the answer cites that exist. */
  cited: number[];
  /** Numbers it cites that were never given: a sign it made them up. */
  unknown: number[];
  /** Sentences with a claim but no citation. */
  uncited: number;
}

/** Reads the [n] citations of an answer and checks each against the sources given. */
export function checkCitations(answer: string, sources: readonly ContextSource[]): CitationCheck {
  const known = new Set(sources.map((s) => s.n));
  const numbers = [...answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap((m) =>
    (m[1] as string).split(',').map((n) => Number.parseInt(n.trim(), 10)),
  );
  const unique = [...new Set(numbers)].sort((a, b) => a - b);
  const sentences = answer
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20 && s !== NOT_IN_DOCS);
  return {
    cited: unique.filter((n) => known.has(n)),
    unknown: unique.filter((n) => !known.has(n)),
    uncited: sentences.filter((s) => !/\[\d/.test(s)).length,
  };
}

export type AskOutcome =
  | { kind: 'answer'; answer: string; sources: ContextSource[]; search: SearchResult }
  | { kind: 'not-in-docs'; reason?: string; sources: ContextSource[]; search: SearchResult }
  | { kind: 'sources-only'; reason: string; sources: ContextSource[]; search: SearchResult };

export interface AskOptions extends SearchOptions {
  /** The local model; NullProvider (AI off) gives the sources only. */
  llm: LlmProvider;
  maxContextChars?: number;
  timeoutMs?: number;
  /**
   * In hybrid mode, below this cosine similarity of the best match the answer is "not in the docs"
   * and the model is not asked: a model handed only weak matches tends to answer anyway.
   */
  minSimilarity?: number;
}

export async function ask(options: AskOptions): Promise<AskOutcome> {
  const found = await search(options);
  const context = buildContext(found.hits, options.maxContextChars);
  const base = { sources: context.sources, search: found };
  if (!context.sources.length)
    return { kind: 'not-in-docs', reason: 'nothing in the index matched', ...base };
  const best = found.topSimilarity;
  if (options.minSimilarity && found.mode === 'hybrid' && (best ?? 0) < options.minSimilarity) {
    return {
      kind: 'not-in-docs',
      reason: `the closest passage is only ${(best ?? 0).toFixed(2)} similar (the floor is ${options.minSimilarity})`,
      ...base,
    };
  }
  if (!(await options.llm.isAvailable())) {
    return {
      kind: 'sources-only',
      reason: 'no language model is available (AI_ENABLED is not true, or Ollama is not running)',
      ...base,
    };
  }
  let answer: string;
  try {
    answer = (
      await options.llm.complete({
        system: ASK_SYSTEM,
        prompt: buildAskPrompt(options.query, context),
        timeoutMs: options.timeoutMs,
      })
    ).trim();
  } catch (error) {
    return { kind: 'sources-only', reason: `the model failed: ${(error as Error).message}`, ...base };
  }
  if (answer.startsWith(NOT_IN_DOCS))
    return { kind: 'not-in-docs', reason: 'the model found no answer in the sources', ...base };
  const check = checkCitations(answer, context.sources);
  if (check.unknown.length) {
    return {
      kind: 'sources-only',
      reason: `the answer cited sources it was not given (${check.unknown.join(', ')})`,
      ...base,
    };
  }
  if (!check.cited.length) return { kind: 'sources-only', reason: 'the answer cited no source', ...base };
  return { kind: 'answer', answer, ...base };
}
