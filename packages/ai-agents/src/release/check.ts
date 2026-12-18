// The release check (Phase 12, I3): every gate's latest result, read from what the runs left on disk,
// in the release agent's hand-off, and its go or no-go note by the rules alone. No model is asked:
// `aiqa release check` and the web app's /release page both use it, so they always agree.
//
// The gates: the latest run of every suite in the run history, the flaky quarantine, the load test's
// SLO thresholds, the UX scorecard, the mutation score, and the agent quality evals. A gate with no
// result yet is "not measured": it is listed, and left out of the decision unless the check is strict.
import fs from 'node:fs';
import path from 'node:path';
import {
  openRunHistory,
  readUxScorecard,
  summarize,
  type StoredRun,
  type UxScorecard,
} from '@aiqa/reporting-engine';
import { quarantineFile, readQuarantine, type QuarantinedTest } from '@aiqa/shared';
import { quarantineSuite, reviewQuarantine } from '../flaky/quarantine';
import type { GatesRelease } from '../handoffs';
import { releaseByRules, renderReleaseNote, type ReleaseNote } from './agent';

export type GateStatus = 'pass' | 'fail' | 'open' | 'not measured';

/** Where a gate's result came from, so a reader can check it. */
export interface GateEvidence {
  /** What it is, in a few words ("run ui-0042", "quarantine.json"). */
  label: string;
  /** A run in the history, for the web app's /runs/<id> page. */
  runId?: string;
  /** A file, relative to the repository root when it is inside it. */
  file?: string;
  /** A page of the web app that shows it. */
  page?: string;
}

export interface ReleaseGate {
  /** Stable key: "suite:ui", "quarantine", "load-slos", "ux", "mutation", "agent-quality". */
  id: string;
  name: string;
  status: GateStatus;
  detail?: string;
  owner?: string;
  evidence?: GateEvidence;
}

/** k6's --summary-export: each threshold is true (or { ok: false }) when it was crossed. */
export interface K6SummaryExport {
  metrics: Record<string, { thresholds?: Record<string, boolean | { ok: boolean }> }>;
}

/** The parts of Stryker's JSON report (mutation-testing-report-schema) the score needs. */
export interface MutationReport {
  files: Record<string, { mutants: { status: string }[] }>;
}

export interface ReleaseSources {
  runs: StoredRun[];
  quarantine: QuarantinedTest[];
  k6?: K6SummaryExport;
  ux?: UxScorecard;
  mutation?: MutationReport;
  /** Files the sources were read from, for the evidence links. */
  files?: Partial<Record<'history' | 'quarantine' | 'k6' | 'ux' | 'mutation', string>>;
}

export interface ReleaseCheckOptions {
  /** What is being released, for the note's headline. */
  release?: string;
  /** Count a gate with no result as open, so it blocks the release. */
  strict?: boolean;
  /** A suite's latest run older than this many days is open, not passed. Default 7. */
  maxAgeDays?: number;
  /** Below this mutation score the gate fails. Default 80, Stryker's `break` in stryker.config.mjs. */
  mutationBreak?: number;
  now?: Date;
}

export interface ReleaseCheck {
  release: string;
  gates: ReleaseGate[];
  /** The note over the measured gates; undefined when no suite has a run to judge it by. */
  note?: ReleaseNote;
  /** 0 on a go, 1 on a no-go or when no suite has a run. */
  exitCode: 0 | 1;
}

/** The suite the agent quality evals record as (`aiqa agents judge all --record`). */
export const AGENT_QUALITY_SUITE = 'agents-quality';
export const MUTATION_BREAK = 80;
const DAY_MS = 86_400_000;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clip = (s: string, max = 300) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const when = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

/** The newest run of each suite, by start time. */
function latestBySuite(runs: StoredRun[]): Map<string, StoredRun> {
  const latest = new Map<string, StoredRun>();
  for (const r of runs) {
    const seen = latest.get(r.run.suite);
    if (!seen || r.run.startedAt > seen.run.startedAt) latest.set(r.run.suite, r);
  }
  return latest;
}

/** One run's gate: failed tests fail it, an empty or old run leaves it open. */
function runGate(
  id: string,
  name: string,
  stored: StoredRun,
  { now, maxAgeDays }: { now: Date; maxAgeDays: number },
): ReleaseGate {
  const s = summarize(stored);
  const evidence: GateEvidence = { label: `run ${s.runId}`, runId: s.runId, page: `/runs/${s.runId}` };
  const ran = `in the run of ${when(s.startedAt)}`;
  if (s.failed > 0)
    return {
      id,
      name,
      status: 'fail',
      detail: clip(`${s.failed} of ${plural(s.total, 'test')} failed ${ran}`),
      owner: 'QA',
      evidence,
    };
  if (s.total === 0)
    return {
      id,
      name,
      status: 'open',
      detail: `the latest run ran no tests (${when(s.startedAt)})`,
      owner: 'QA',
      evidence,
    };
  const ageDays = Math.floor((now.getTime() - Date.parse(s.startedAt)) / DAY_MS);
  if (ageDays > maxAgeDays)
    return {
      id,
      name,
      status: 'open',
      detail: `the latest run is ${plural(ageDays, 'day')} old (${when(s.startedAt)}): run it again`,
      owner: 'QA',
      evidence,
    };
  return {
    id,
    name,
    status: 'pass',
    detail: `${plural(s.total, 'test')}${s.flaky ? `, ${s.flaky} flaky` : ''} ${ran}`,
    evidence,
  };
}

function quarantineGate(sources: ReleaseSources): ReleaseGate {
  const evidence: GateEvidence = {
    label: 'quarantine list',
    file: sources.files?.quarantine,
    page: '/flaky',
  };
  const tests = sources.quarantine;
  if (!tests.length)
    return {
      id: 'quarantine',
      name: 'Flaky quarantine is empty',
      status: 'pass',
      detail: 'no test is in quarantine',
      evidence,
    };
  const review = reviewQuarantine(tests, sources.runs);
  const due = review.filter((r) => r.release).length;
  return {
    id: 'quarantine',
    name: 'Flaky quarantine is empty',
    status: 'open',
    detail: clip(
      `${plural(tests.length, 'test')} in quarantine, left out of the suites${due ? ` (${due} passed enough quarantine runs to come back)` : ''}: ${tests.map((t) => t.title).join('; ')}`,
    ),
    owner: 'QA',
    evidence,
  };
}

const crossed = (v: boolean | { ok: boolean }) => (typeof v === 'boolean' ? v : !v.ok);

function loadGate(sources: ReleaseSources): ReleaseGate {
  const name = 'Load test meets its SLOs';
  const evidence: GateEvidence = { label: 'k6 summary', file: sources.files?.k6 };
  const thresholds = Object.entries(sources.k6?.metrics ?? {}).flatMap(([metric, m]) =>
    Object.entries(m.thresholds ?? {}).map(([expr, v]) => ({
      name: `${metric} ${expr}`,
      crossed: crossed(v),
    })),
  );
  if (!sources.k6 || !thresholds.length)
    return {
      id: 'load-slos',
      name,
      status: 'not measured',
      detail: 'no k6 summary with thresholds yet: pnpm perf:load load',
    };
  const missed = thresholds.filter((t) => t.crossed);
  return missed.length
    ? {
        id: 'load-slos',
        name,
        status: 'fail',
        detail: clip(
          `${plural(missed.length, 'threshold')} crossed: ${missed.map((t) => t.name).join('; ')}`,
        ),
        owner: 'performance',
        evidence,
      }
    : {
        id: 'load-slos',
        name,
        status: 'pass',
        detail: `all ${plural(thresholds.length, 'threshold')} held`,
        evidence,
      };
}

function uxGate(sources: ReleaseSources): ReleaseGate {
  const name = 'UX scorecard has no new findings';
  const card = sources.ux;
  if (!card?.surfaces.length)
    return {
      id: 'ux',
      name,
      status: 'not measured',
      detail: 'no UX scorecard yet: pnpm report:allure after the ux suite',
    };
  const evidence: GateEvidence = { label: 'UX scorecard', file: sources.files?.ux, page: '/kpis' };
  const fresh = card.surfaces.flatMap((s) => s.newFindings.map((f) => `${s.surface}: ${f}`));
  return fresh.length
    ? {
        id: 'ux',
        name,
        status: 'fail',
        detail: clip(`${plural(fresh.length, 'new finding')} (score ${card.score}%): ${fresh.join('; ')}`),
        owner: 'design',
        evidence,
      }
    : { id: 'ux', name, status: 'pass', detail: `score ${card.score}%, nothing new`, evidence };
}

/** Stryker's score: killed and timed-out mutants over every mutant that the tests could have caught. */
export function mutationScore(report: MutationReport): { score: number; mutants: number } | undefined {
  const all = Object.values(report.files).flatMap((f) => f.mutants.map((m) => m.status));
  const caught = all.filter((s) => s === 'Killed' || s === 'Timeout').length;
  const valid = caught + all.filter((s) => s === 'Survived' || s === 'NoCoverage').length;
  return valid ? { score: Math.round((caught / valid) * 1000) / 10, mutants: valid } : undefined;
}

function mutationGate(sources: ReleaseSources, breakAt: number): ReleaseGate {
  const name = `Mutation score is at least ${breakAt}%`;
  const scored = sources.mutation && mutationScore(sources.mutation);
  if (!scored)
    return {
      id: 'mutation',
      name,
      status: 'not measured',
      detail: 'no mutation report yet: pnpm test:mutation',
    };
  const evidence: GateEvidence = { label: 'mutation report', file: sources.files?.mutation };
  const detail = `${scored.score}% of ${plural(scored.mutants, 'mutant')} caught`;
  return scored.score < breakAt
    ? { id: 'mutation', name, status: 'fail', detail, owner: 'QA', evidence }
    : { id: 'mutation', name, status: 'pass', detail, evidence };
}

/** Every gate, measured or not: the suites (alphabetically), then the five others. */
export function releaseGates(sources: ReleaseSources, options: ReleaseCheckOptions = {}): ReleaseGate[] {
  const ctx = { now: options.now ?? new Date(), maxAgeDays: options.maxAgeDays ?? 7 };
  const latest = latestBySuite(sources.runs);
  const isSuite = (suite: string) => suite !== AGENT_QUALITY_SUITE && !suite.endsWith(quarantineSuite(''));
  const suites = [...latest.keys()].filter(isSuite).sort((a, b) => a.localeCompare(b));
  const suiteGates = suites.length
    ? suites.map((s) => runGate(`suite:${s}`, `Suite ${s} passes`, latest.get(s)!, ctx))
    : [
        {
          id: 'suites',
          name: 'Test suites pass',
          status: 'not measured' as const,
          detail: 'no run in the history yet: run a suite with AIQA_HISTORY set',
        },
      ];
  const quality = latest.get(AGENT_QUALITY_SUITE);
  return [
    ...suiteGates,
    quarantineGate(sources),
    loadGate(sources),
    uxGate(sources),
    mutationGate(sources, options.mutationBreak ?? MUTATION_BREAK),
    quality
      ? runGate('agent-quality', 'Agent quality evals pass', quality, ctx)
      : {
          id: 'agent-quality',
          name: 'Agent quality evals pass',
          status: 'not measured',
          detail: 'no agent quality run yet: pnpm aiqa agents judge all --record',
        },
  ];
}

/** The gates, the release agent's note by its rules, and the exit code. */
export function releaseCheck(sources: ReleaseSources, options: ReleaseCheckOptions = {}): ReleaseCheck {
  const release = options.release ?? 'this build';
  const gates = releaseGates(sources, options).map((g) =>
    options.strict && g.status === 'not measured'
      ? {
          ...g,
          status: 'open' as const,
          detail: `no result yet: ${g.detail ?? 'run it'}`,
          owner: g.owner ?? 'QA',
        }
      : g,
  );
  const measured = gates.filter((g) => g.status !== 'not measured');
  // No suite run at all: the other gates alone (an empty quarantine, say) cannot make it a go.
  if (!measured.some((g) => g.id.startsWith('suite')) && !options.strict)
    return { release, gates, exitCode: 1 };
  const handoff: GatesRelease = {
    release,
    gates: measured.map((g) => ({
      name: g.name,
      status: g.status as 'pass' | 'fail' | 'open',
      ...(g.detail ? { detail: g.detail } : {}),
      ...(g.owner ? { owner: g.owner } : {}),
    })),
  };
  const note: ReleaseNote = {
    ...releaseByRules(handoff),
    release,
    gates: handoff.gates,
    source: 'rules',
  };
  return { release, gates, note, exitCode: note.decision === 'go' ? 0 : 1 };
}

/** The check as Markdown: the release agent's note, then what was not measured and the evidence. */
export function renderReleaseCheck(check: ReleaseCheck): string {
  const unmeasured = check.gates.filter((g) => g.status === 'not measured');
  const evidence = check.gates.filter((g) => g.evidence);
  return [
    check.note
      ? renderReleaseNote(check.note).trimEnd()
      : `# Release ${check.release}: NO-GO\n\nNo suite has a run in the history yet, so there is nothing to call it a go on.`,
    ...(unmeasured.length
      ? [
          '',
          '## Not measured',
          '',
          ...unmeasured.map((g) => `- **${g.name}**: ${g.detail ?? 'no result yet'}.`),
        ]
      : []),
    ...(evidence.length
      ? [
          '',
          '## Evidence',
          '',
          ...evidence.map(
            (g) => `- ${g.name}: ${g.evidence!.label}${g.evidence!.file ? ` (${g.evidence!.file})` : ''}`,
          ),
        ]
      : []),
    '',
  ].join('\n');
}

export interface ReleaseSourcePaths {
  /** The repository root; the other paths default to their usual places under it. */
  root: string;
  historyDir?: string;
  quarantineFile?: string;
  k6Summary?: string;
  uxScorecard?: string;
  mutationReport?: string;
  /** How many runs to read from the history. Default 1000. */
  limit?: number;
}

const readJson = <T>(file: string): T | undefined => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return undefined;
  }
};

/** Every source from disk; a missing file is a gate not measured, never an error. */
export function readReleaseSources(p: ReleaseSourcePaths): ReleaseSources {
  const at = (rel: string) => path.join(p.root, rel);
  const files = {
    history: p.historyDir ?? at('.aiqa/history'),
    quarantine: p.quarantineFile ?? quarantineFile(),
    k6: p.k6Summary ?? at('packages/load-tests/results/summary.json'),
    ux: p.uxScorecard ?? at('.aiqa/ux-scorecard.json'),
    mutation: p.mutationReport ?? at('reports/mutation/mutation.json'),
  };
  const repo = openRunHistory(files.history);
  let runs: StoredRun[];
  try {
    runs = repo.listRuns(p.limit ?? 1000);
  } finally {
    repo.close();
  }
  const shown = (f: string) => {
    const rel = path.relative(p.root, f);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : f;
  };
  return {
    runs,
    quarantine: readQuarantine(files.quarantine),
    k6: readJson<K6SummaryExport>(files.k6),
    ux: readUxScorecard(files.ux),
    mutation: readJson<MutationReport>(files.mutation),
    files: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, shown(f)])),
  };
}
