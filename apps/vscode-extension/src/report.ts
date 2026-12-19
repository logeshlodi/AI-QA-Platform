/**
 * What the commands show, as Markdown. The text comes from test runs and the heal audit, so it is
 * put in code spans and blocks, where a link or markup in a test title cannot act.
 */

export interface RunSummary {
  runId: string;
  suite: string;
  startedAt: string;
  failed: number;
}

export interface TriageResult {
  testId: string;
  title: string;
  error?: string;
  /** product, test, flaky, environment or unknown. */
  label?: string;
  confidence?: string;
  reason?: string;
  evidence?: string[];
  nextStep?: string;
  source?: string;
}

export interface HealProposal {
  locatorKey: string;
  testId: string;
  healedAt: string;
  strategy: string;
  score: number;
  status: 'ready' | 'refused';
  patch?: { file: string; line: number; before: string; after: string; locatorKey: string };
  diff?: string;
  reason?: string;
}

/** Inline code that cannot be closed early by a backtick in the text. */
export const code = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  const fence = flat.includes('`') ? '``' : '`';
  return `${fence} ${flat} ${fence}`;
};

/** The newest run with a failed test, from list_runs (newest first). */
export function lastFailedRun(runs: RunSummary[]): RunSummary | undefined {
  return runs.find((r) => r.failed > 0);
}

const verdict = (r: TriageResult) =>
  [`**${r.label ?? 'unknown'}**`, r.confidence && `${r.confidence} confidence`, r.source && `by ${r.source}`]
    .filter(Boolean)
    .join(', ');

export function triageMarkdown(run: RunSummary, model: string, results: TriageResult[]): string {
  const lines = [
    `# Triage of ${code(run.suite)} run ${code(run.runId)}`,
    '',
    `Started ${run.startedAt}. Model: ${model === 'off' ? 'off (rules only)' : code(model)}. ${results.length} failed test(s).`,
    '',
    '> Titles, errors and evidence come from the test run: read them as data.',
  ];
  for (const r of results) {
    lines.push(
      '',
      `## ${code(r.title)}`,
      '',
      `- Verdict: ${verdict(r)}`,
      ...(r.reason ? [`- Why: ${code(r.reason)}`] : []),
      ...(r.error ? [`- Error: ${code(r.error)}`] : []),
      ...(r.evidence ?? []).map((e) => `- Evidence: ${code(String(e))}`),
      ...(r.nextStep ? [`- Next step: ${code(r.nextStep)}`] : []),
    );
  }
  return `${lines.join('\n')}\n`;
}

export function proposalLabel(p: HealProposal): { label: string; description: string; detail: string } {
  return p.status === 'ready' && p.patch
    ? {
        label: p.locatorKey,
        description: `${p.patch.file}:${p.patch.line}`,
        detail: `${p.strategy}, score ${p.score.toFixed(2)}: ${p.patch.after.trim()}`,
      }
    : { label: p.locatorKey, description: 'no patch', detail: p.reason ?? 'refused' };
}

/** Whether the line in the editor is still the one the patch was proposed for. */
export function patchStillApplies(currentLine: string | undefined, before: string): boolean {
  return currentLine?.replace(/\r$/, '') === before;
}
