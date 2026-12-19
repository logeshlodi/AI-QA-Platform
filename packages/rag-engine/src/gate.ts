// The RAG eval's gate (Phase 11, A5): a night's measures against the last recorded night's, so a
// change that makes retrieval or answers worse fails the nightly instead of drifting by unnoticed.
//
// Why compare with the last run instead of fixed floors: the measures depend on the model and the
// embedder on that laptop, so a floor that suits one setup is too strict or too loose for another.
// The CI floor (`--min-recall`) stays for keyword-only search, where the numbers do not move.

/** What the gate compares, and how far each may fall before it counts as a drop. */
export interface GateMeasure {
  /** The metric's name in the run history. */
  key: string;
  label: string;
  /** Where it was recorded: the retrieval result or the answers result. */
  part: 'retrieval' | 'answers';
  /** The largest fall that is still noise. Ratios run 0 to 1; judge scores 1 to 5. */
  tolerance: number;
}

/**
 * Retrieval runs with the same embedder and questions, but the index is rebuilt from the repository,
 * which changes most nights: build 26 (18 Dec) indexed 33 new and 629 changed files, and MRR moved
 * from 0.745 to 0.739 while recall held. So a retrieval measure may fall by about one of the 40
 * questions (0.025) before it counts as a drop: one question slipping one rank is the corpus moving,
 * not retrieval getting worse. Answers come from a
 * sample of questions and a model, so one question changing its outcome must not fail the night: on
 * the nightly 12 questions one answer is about 0.09 of a ratio.
 */
export const RAG_GATE_MEASURES: readonly GateMeasure[] = [
  { key: 'recall', label: 'recall@k', part: 'retrieval', tolerance: 0.025 },
  { key: 'mrr', label: 'MRR', part: 'retrieval', tolerance: 0.025 },
  { key: 'precision', label: 'context precision', part: 'retrieval', tolerance: 0.025 },
  { key: 'context_recall', label: 'context recall', part: 'retrieval', tolerance: 0.025 },
  { key: 'answered', label: 'answered', part: 'answers', tolerance: 0.1 },
  { key: 'cited_expected', label: 'cited the right file', part: 'answers', tolerance: 0.1 },
  { key: 'declined', label: 'declined when the docs do not say', part: 'answers', tolerance: 0.1 },
  { key: 'faithfulness', label: 'faithfulness (1 to 5)', part: 'answers', tolerance: 0.5 },
  { key: 'relevance', label: 'answer relevance (1 to 5)', part: 'answers', tolerance: 0.5 },
];

/** One part of a run as the gate sees it: its metrics, and how many questions it asked. */
export interface GatePart {
  metrics: Readonly<Record<string, number>>;
}

export interface GateRun {
  /** The model and options, as recorded: runs are compared only within the same setup. */
  environment: string;
  /** Whether that run passed: a run that failed the gate never becomes the one to beat. */
  passed: boolean;
  retrieval?: GatePart;
  answers?: GatePart & { asked: number; skipped: number };
}

export interface GateDrop {
  measure: GateMeasure;
  before: number;
  now: number;
}

export interface GateResult {
  drops: GateDrop[];
  /** Measures that were compared and held. */
  held: string[];
  /** Why a part was not compared, when it was not. */
  notes: string[];
}

/**
 * Compares a run with the latest earlier run in the same setup that passed. Answers are compared
 * with the latest such run that asked the same number of questions, all of them, since a different
 * sample is a different test: the nightly's 12 compare with the last nightly, the weekly's full set
 * with the last weekly. A measure missing from either run is not compared.
 */
export function compareRagRuns(now: GateRun, history: readonly GateRun[]): GateResult {
  const result: GateResult = { drops: [], held: [], notes: [] };
  const earlier = history.filter((run) => run.passed && run.environment === now.environment);
  const retrieval = [...earlier].reverse().find((run) => run.retrieval);
  const answers =
    now.answers && now.answers.skipped === 0
      ? [...earlier]
          .reverse()
          .find((run) => run.answers && run.answers.skipped === 0 && run.answers.asked === now.answers?.asked)
      : undefined;
  if (!retrieval) result.notes.push('no earlier passing run in this setup: this run is the baseline');
  if (now.answers && !answers)
    result.notes.push(
      now.answers.skipped
        ? 'answers not compared: this run ran out of time before asking every question'
        : 'answers not compared: no earlier passing run asked the same questions',
    );
  for (const measure of RAG_GATE_MEASURES) {
    const before = measure.part === 'retrieval' ? retrieval : answers;
    const current = now[measure.part]?.metrics[measure.key];
    const previous = before?.[measure.part]?.metrics[measure.key];
    if (current === undefined || previous === undefined) continue;
    if (previous - current > measure.tolerance)
      result.drops.push({ measure, before: previous, now: current });
    else result.held.push(measure.label);
  }
  return result;
}

/** The gate's verdict in the repository's what, rule, consequence, fix form, one line per drop. */
export function formatGate(result: GateResult): string {
  const lines = result.notes.map((note) => `Gate: ${note}.`);
  if (result.held.length) lines.push(`Gate: held ${result.held.join(', ')}.`);
  for (const { measure, before, now } of result.drops)
    lines.push(
      `Gate: ${measure.label} fell from ${before} to ${now} breaks "no measure in rag:eval drops": ` +
        'retrieval or answers got worse since the last run. Find the change since then (docs, chunking, ' +
        'model, options) and fix it; a run with --record and without --gate sets a new baseline on purpose.',
    );
  return lines.join('\n');
}
