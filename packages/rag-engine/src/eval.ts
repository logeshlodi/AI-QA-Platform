// The retrieval eval: a golden set of questions, each with the files that hold the answer, scored by
// recall@k (is any expected file in the top k?), MRR (how high is the first one?), context precision
// (how much of the top k is expected) and context recall (how many expected files made it). CI runs it
// keyword-only against a floor; the laptop runs it with the model (R2 gate: recall@5 ≥ 0.80).
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Hit } from './types';

export const GOLDEN_FILE = path.resolve(__dirname, '..', 'eval', 'golden.jsonl');

/**
 * Questions nobody tunes the search on: written from page and test titles before any of them was
 * searched. A change that raises the golden set but not this one only fits the golden set.
 */
export const HOLDOUT_FILE = path.resolve(__dirname, '..', 'eval', 'holdout.jsonl');

export const goldenQuestion = z.object({
  id: z.string().min(1),
  question: z.string().min(10),
  /** Any one of these paths in the top k counts as found. */
  expect: z.array(z.string().min(1)).min(1),
  /** What the question exercises, for the report: exact names, meaning, code, records. */
  kind: z.enum(['keyword', 'semantic', 'code', 'record']),
});
export type GoldenQuestion = z.infer<typeof goldenQuestion>;

export function parseGolden(jsonl: string): GoldenQuestion[] {
  return jsonl
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((line, i) => {
      const parsed = goldenQuestion.safeParse(JSON.parse(line));
      if (!parsed.success) throw new Error(`question set line ${i + 1}: ${parsed.error.message}`);
      return parsed.data;
    });
}

export function readGolden(file = GOLDEN_FILE): GoldenQuestion[] {
  return parseGolden(fs.readFileSync(file, 'utf8'));
}

export interface QuestionScore {
  id: string;
  kind: GoldenQuestion['kind'];
  /** 1-based rank of the first expected path among the hits, or undefined when it is not there. */
  rank?: number;
  top: string[];
  /** Context precision: the share of the places in the top k that the golden set expects. */
  precision: number;
  /** Context recall: the share of the expected places that are in the top k. */
  contextRecall: number;
}

export interface EvalReport {
  k: number;
  questions: number;
  recall: number;
  mrr: number;
  /** Mean context precision and context recall over the questions (see QuestionScore). */
  precision: number;
  contextRecall: number;
  byKind: Record<string, { questions: number; recall: number }>;
  misses: QuestionScore[];
  scores: QuestionScore[];
}

/** Paths of hits in order, each once: two chunks of one file count as one place. */
export function rankedPaths(hits: readonly Hit[]): string[] {
  return [...new Set(hits.map((h) => h.chunk.path))];
}

export function scoreQuestion(q: GoldenQuestion, hits: readonly Hit[]): QuestionScore {
  const top = rankedPaths(hits);
  const index = top.findIndex((p) => q.expect.includes(p));
  const relevant = top.filter((p) => q.expect.includes(p)).length;
  return {
    id: q.id,
    kind: q.kind,
    top,
    ...(index >= 0 ? { rank: index + 1 } : {}),
    // Places, not chunks: two chunks of one expected file are one relevant place, so a file that
    // fills the top k does not look more precise than one that appears once.
    precision: top.length ? relevant / top.length : 0,
    contextRecall: relevant / new Set(q.expect).size,
  };
}

export async function runRetrievalEval(
  golden: readonly GoldenQuestion[],
  retrieve: (question: string) => Promise<Hit[]>,
  k = 5,
): Promise<EvalReport> {
  const scores: QuestionScore[] = [];
  for (const q of golden) scores.push(scoreQuestion(q, (await retrieve(q.question)).slice(0, k)));
  const found = (s: QuestionScore) => s.rank !== undefined && s.rank <= k;
  const ratio = (n: number, d: number) => (d ? Number((n / d).toFixed(3)) : 0);
  const byKind: EvalReport['byKind'] = {};
  for (const s of scores) {
    const entry = (byKind[s.kind] ??= { questions: 0, recall: 0 });
    entry.questions++;
    if (found(s)) entry.recall++;
  }
  for (const entry of Object.values(byKind)) entry.recall = ratio(entry.recall, entry.questions);
  return {
    k,
    questions: scores.length,
    recall: ratio(scores.filter(found).length, scores.length),
    mrr: ratio(
      scores.reduce((sum, s) => sum + (found(s) ? 1 / (s.rank as number) : 0), 0),
      scores.length,
    ),
    precision: ratio(
      scores.reduce((sum, s) => sum + s.precision, 0),
      scores.length,
    ),
    contextRecall: ratio(
      scores.reduce((sum, s) => sum + s.contextRecall, 0),
      scores.length,
    ),
    byKind,
    misses: scores.filter((s) => !found(s)),
    scores,
  };
}
