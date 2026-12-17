// Text for the `aiqa rag` commands. The work is in @aiqa/rag-engine; these only format.
import {
  citeLabel,
  type AnswerReport,
  type AskOutcome,
  type ContextSource,
  type EvalReport,
  type IndexReport,
  type IndexStatus,
  type SearchResult,
} from '@aiqa/rag-engine';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function formatIndexReport(report: IndexReport, reason: string, location: string): string {
  const d = report.documents;
  const lines = [
    `Indexed into ${location} with ${reason}${report.rebuilt ? ' (rebuilt)' : ''}.`,
    `  documents: ${d.added} new, ${d.changed} changed, ${d.removed} removed, ${d.unchanged} unchanged`,
    report.model === 'none'
      ? `  chunks: ${report.chunks.total} in the index, keyword search only`
      : `  chunks: ${report.chunks.total} in the index; ${report.chunks.embedded} embedded, ${report.chunks.reused} vectors reused`,
    `  took ${report.seconds} s`,
  ];
  return lines.join('\n');
}

/** Lists at most this many paths per group, so a first run does not print a thousand lines. */
const SHOW = 10;

function group(title: string, paths: string[]): string[] {
  if (!paths.length) return [];
  const shown = paths.slice(0, SHOW).map((p) => `    ${p}`);
  if (paths.length > SHOW) shown.push(`    … and ${paths.length - SHOW} more`);
  return [`  ${title} (${paths.length}):`, ...shown];
}

export function formatIndexStatus(status: IndexStatus): string {
  if (!status.model) {
    return `No index at ${status.location} yet. Build it with: pnpm aiqa rag index`;
  }
  const c = status.counts;
  const lines = [
    `Index at ${status.location}`,
    `  model: ${status.model === 'none' ? 'none (keyword search only)' : `${status.model}, ${status.dims} dimensions`}`,
    `  chunk size: ${status.chunkSize} characters; built ${status.builtAt}`,
    `  ${plural(c.documents, 'document')}, ${plural(c.chunks, 'chunk')}, ${plural(c.vectors, 'vector')}`,
  ];
  if (status.upToDate) return [...lines, 'Up to date.'].join('\n');
  return [
    ...lines,
    'Out of date: run pnpm aiqa rag index.',
    ...group('not indexed yet', status.stale.added),
    ...group('changed since', status.stale.changed),
    ...group('deleted, still indexed', status.stale.removed),
  ].join('\n');
}

/** One line per hit: rank, where it is from, and the start of its text. */
export function formatHits(result: SearchResult): string {
  if (!result.hits.length) return `Nothing found${result.note ? ` (${result.note})` : ''}.`;
  const lines = result.hits.map(({ chunk }, i) => {
    const preview = chunk.text.replace(/\s+/g, ' ').trim().slice(0, 140);
    const flag = chunk.trust === 'untrusted' ? ' [untrusted]' : '';
    return `${i + 1}. ${citeLabel(chunk)}${flag}\n   ${preview}${chunk.text.length > 140 ? '…' : ''}`;
  });
  const how = result.mode === 'hybrid' ? 'keyword and vector search' : `keyword search (${result.note})`;
  return [`${result.hits.length} result(s), by ${how}:`, ...lines].join('\n');
}

function sourceList(sources: readonly ContextSource[]): string[] {
  return sources.map((s) => `  [${s.n}] ${citeLabel(s)}${s.trust === 'untrusted' ? ' [untrusted]' : ''}`);
}

export function formatAsk(outcome: AskOutcome): string {
  switch (outcome.kind) {
    case 'answer':
      return [outcome.answer, '', 'Sources:', ...sourceList(outcome.sources)].join('\n');
    case 'not-in-docs':
      return outcome.sources.length
        ? [
            `The documents do not say${outcome.reason ? ` (${outcome.reason})` : ''}. The closest sources were:`,
            ...sourceList(outcome.sources),
          ].join('\n')
        : 'The documents do not say: nothing in the index matched.';
    case 'sources-only':
      return [
        `No answer shown: ${outcome.reason}. The sources to read:`,
        ...sourceList(outcome.sources),
      ].join('\n');
  }
}

const pct = (n: number) => `${Math.round(n * 1000) / 10} %`;

export function formatRetrievalEval(report: EvalReport, label: string): string {
  const kinds = Object.entries(report.byKind)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([kind, v]) => `  ${kind}: ${pct(v.recall)} of ${v.questions}`);
  const misses = report.misses.map((m) => `  ${m.id}: got ${m.top.slice(0, 3).join(', ') || 'nothing'}`);
  return [
    `Retrieval eval, ${label}: recall@${report.k} ${pct(report.recall)} (${report.questions - report.misses.length} of ${report.questions}), MRR ${report.mrr}`,
    `  context precision ${pct(report.precision)}, context recall ${pct(report.contextRecall)}`,
    ...kinds,
    ...(misses.length ? ['Missed:', ...misses] : []),
  ].join('\n');
}

export function formatAnswerEval(report: AnswerReport): string {
  const sim = (v?: number) => (v === undefined ? 'n/a' : v.toFixed(2));
  const wrong = report.scores
    .filter((s) => !s.correct)
    .map(
      (s) =>
        `  ${s.id}: ${s.answerable ? `no answer (${s.reason ?? s.outcome})` : 'answered a question the docs do not cover'}`,
    );
  return [
    `Answer eval: ${pct(report.answered)} of ${report.answerable} answerable questions answered with valid citations; ${pct(report.citedExpected)} of those cite an expected file.`,
    `  Declined ${pct(report.declined)} of ${report.unanswerable} questions the docs do not cover.`,
    ...(report.faithfulness === undefined ? [] : [`  Faithfulness (judge, 1 to 5): ${report.faithfulness}`]),
    ...(report.relevance === undefined ? [] : [`  Answer relevance (judge, 1 to 5): ${report.relevance}`]),
    `  Best-match similarity, median: answerable ${sim(report.similarity.answerable)}, not covered ${sim(report.similarity.unanswerable)} (RAG_MIN_SIMILARITY sits between them).`,
    ...(report.skipped
      ? [
          `  The time ran out (--budget) with ${report.skipped} questions still to ask; the figures cover the ones it asked.`,
        ]
      : []),
    ...(wrong.length ? ['Wrong:', ...wrong] : []),
  ].join('\n');
}
