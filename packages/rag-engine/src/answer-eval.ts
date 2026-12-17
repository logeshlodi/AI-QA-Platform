// The answer eval: what `rag ask` does with the model, on the laptop. Retrieval can find the right file
// and the answer can still be wrong, so this scores the answers themselves:
//   - answered: the share of answerable questions that got an answer whose citations all held up
//   - cited the right file: the share of those answers that cite a file the golden set expects
//   - said "not in the docs": the share of unanswerable questions that got no answer (the plan's
//     "correct not-in-the-docs answers")
//   - faithfulness: a judge model's 1 to 5 on whether every claim is in the cited sources (optional;
//     the CLI passes the ai-agents judge, which rag-engine cannot import without a cycle)
//   - answer relevance: the same judge's 1 to 5 on whether the answer addresses the question asked
// It also prints the best-match similarity of each group, to tune RAG_MIN_SIMILARITY by data.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { AskOutcome } from './ask';
import type { GoldenQuestion } from './eval';

export const NEGATIVE_FILE = path.resolve(__dirname, '..', 'eval', 'not-in-docs.jsonl');

export const negativeQuestion = z.object({ id: z.string().min(1), question: z.string().min(10) });
export type NegativeQuestion = z.infer<typeof negativeQuestion>;

export function parseNegatives(jsonl: string): NegativeQuestion[] {
  return jsonl
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((line, i) => {
      const parsed = negativeQuestion.safeParse(JSON.parse(line));
      if (!parsed.success) throw new Error(`not-in-docs.jsonl line ${i + 1}: ${parsed.error.message}`);
      return parsed.data;
    });
}

export function readNegatives(file = NEGATIVE_FILE): NegativeQuestion[] {
  return parseNegatives(fs.readFileSync(file, 'utf8'));
}

/** A judge's scores for one answer, each 1 to 5. */
export interface AnswerJudgement {
  /** Is every claim in the cited sources? */
  faithfulness: number;
  /** Does the answer address the question that was asked? */
  relevance?: number;
}

/**
 * Scores one answer 1 to 5 for faithfulness to its sources, and for relevance when the judge gives
 * it; undefined when there is no judgement. A bare number is a faithfulness score.
 */
export type FaithfulnessJudge = (
  question: string,
  outcome: Extract<AskOutcome, { kind: 'answer' }>,
) => Promise<number | AnswerJudgement | undefined>;

export interface AnswerScore {
  id: string;
  answerable: boolean;
  outcome: AskOutcome['kind'];
  /** Why there was no answer, when there was none. */
  reason?: string;
  /** Answerable and answered: does a citation point at an expected file? */
  citedExpected?: boolean;
  faithfulness?: number;
  relevance?: number;
  topSimilarity?: number;
  /** Did it do the right thing: answer an answerable question, or decline an unanswerable one. */
  correct: boolean;
}

export interface AnswerReport {
  answerable: number;
  unanswerable: number;
  /** Shares from 0 to 1, rounded to three places. */
  answered: number;
  citedExpected: number;
  declined: number;
  /** Mean judge score of the answers that were judged, 1 to 5. */
  faithfulness?: number;
  /** Mean judge score for answering the question asked, 1 to 5, when the judge gave one. */
  relevance?: number;
  /** Median best-match similarity per group, hybrid mode only. */
  similarity: { answerable?: number; unanswerable?: number };
  scores: AnswerScore[];
  /** Questions left unasked because the time ran out (see `stopAt`); 0 when all were asked. */
  skipped: number;
}

/**
 * At most `max` questions, spread evenly over both sets so a short run still covers every part of
 * the docs: each set keeps its share of `max`, and the unanswerable set keeps at least one question
 * so declining is always measured. The same input gives the same pick, so nights compare.
 */
export function sampleEvalQuestions<G, N>(
  golden: readonly G[],
  negatives: readonly N[],
  max: number,
): { golden: G[]; negatives: N[] } {
  const total = golden.length + negatives.length;
  if (max >= total) return { golden: [...golden], negatives: [...negatives] };
  const negativeShare = negatives.length ? Math.max(1, Math.round((max * negatives.length) / total)) : 0;
  return { golden: spread(golden, max - negativeShare), negatives: spread(negatives, negativeShare) };
}

function spread<T>(items: readonly T[], count: number): T[] {
  if (count <= 0) return [];
  if (count >= items.length) return [...items];
  return Array.from({ length: count }, (_, i) => items[Math.floor((i * items.length) / count)] as T);
}

const ratio = (n: number, d: number) => (d ? Number((n / d).toFixed(3)) : 0);

export function median(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  return Number(value.toFixed(3));
}

export async function runAnswerEval(options: {
  golden: readonly GoldenQuestion[];
  negatives: readonly NegativeQuestion[];
  ask: (question: string) => Promise<AskOutcome>;
  judge?: FaithfulnessJudge;
  onProgress?: (done: number, total: number) => void;
  /**
   * Epoch ms after which no new question is asked. The scores so far are still returned, so a run
   * that is running out of time records what it measured instead of being killed with nothing.
   */
  stopAt?: number;
  now?: () => number;
}): Promise<AnswerReport> {
  const scores: AnswerScore[] = [];
  const total = options.golden.length + options.negatives.length;
  const progress = () => options.onProgress?.(scores.length, total);
  const now = options.now ?? Date.now;
  const outOfTime = () => options.stopAt !== undefined && now() >= options.stopAt;

  for (const q of options.golden) {
    if (outOfTime()) break;
    const outcome = await options.ask(q.question);
    const common = { id: q.id, answerable: true, outcome: outcome.kind, ...similarityOf(outcome) };
    if (outcome.kind !== 'answer') {
      scores.push({ ...common, correct: false, ...(outcome.reason ? { reason: outcome.reason } : {}) });
    } else {
      const cited = new Set([...outcome.answer.matchAll(/\[(\d+)/g)].map((m) => Number(m[1])));
      const citedExpected = outcome.sources.some((s) => cited.has(s.n) && q.expect.includes(s.path));
      const judged = options.judge ? await options.judge(q.question, outcome) : undefined;
      const scored = typeof judged === 'number' ? { faithfulness: judged } : judged;
      scores.push({
        ...common,
        citedExpected,
        correct: true,
        ...(scored === undefined ? {} : { faithfulness: scored.faithfulness }),
        ...(scored?.relevance === undefined ? {} : { relevance: scored.relevance }),
      });
    }
    progress();
  }
  for (const q of options.negatives) {
    if (outOfTime()) break;
    const outcome = await options.ask(q.question);
    scores.push({
      id: q.id,
      answerable: false,
      outcome: outcome.kind,
      ...similarityOf(outcome),
      // An answer that failed its citation check was not shown either, but only an explicit
      // "not in the docs" counts as declining: sources-only means the model tried and failed.
      correct: outcome.kind === 'not-in-docs',
    });
    progress();
  }

  const positive = scores.filter((s) => s.answerable);
  const negative = scores.filter((s) => !s.answerable);
  const answered = positive.filter((s) => s.outcome === 'answer');
  const judged = answered.flatMap((s) => (s.faithfulness === undefined ? [] : [s.faithfulness]));
  const relevant = answered.flatMap((s) => (s.relevance === undefined ? [] : [s.relevance]));
  const mean = (values: number[]) => Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2));
  const sims = (group: AnswerScore[]) =>
    median(group.flatMap((s) => (s.topSimilarity === undefined ? [] : [s.topSimilarity])));
  const answerableSim = sims(positive);
  const unanswerableSim = sims(negative);
  return {
    answerable: positive.length,
    unanswerable: negative.length,
    answered: ratio(answered.length, positive.length),
    citedExpected: ratio(answered.filter((s) => s.citedExpected).length, answered.length),
    declined: ratio(negative.filter((s) => s.correct).length, negative.length),
    ...(judged.length ? { faithfulness: mean(judged) } : {}),
    ...(relevant.length ? { relevance: mean(relevant) } : {}),
    similarity: {
      ...(answerableSim === undefined ? {} : { answerable: answerableSim }),
      ...(unanswerableSim === undefined ? {} : { unanswerable: unanswerableSim }),
    },
    scores,
    skipped: total - scores.length,
  };
}

function similarityOf(outcome: AskOutcome): { topSimilarity?: number } {
  const value = outcome.search.topSimilarity;
  return value === undefined ? {} : { topSimilarity: Number(value.toFixed(3)) };
}
