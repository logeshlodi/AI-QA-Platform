// Text for `aiqa rag index` and `aiqa rag status`. The work is in @aiqa/rag-engine; these only format.
import type { IndexReport, IndexStatus } from '@aiqa/rag-engine';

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
