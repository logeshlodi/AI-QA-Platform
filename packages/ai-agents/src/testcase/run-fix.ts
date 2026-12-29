// Run and fix (Phase 11, Sprint A4): the step after a generated spec passes its checks. The spec runs
// in Chromium with a trace; when it fails, Triage decides why. A script problem goes back to the
// generator with the run's error and trace, up to three tries in all, then the loop stops and says
// why. A product failure is the bug agent's input, because a spec must never be "fixed" until it agrees
// with a broken application. The first failure of a spec that never passed gets one correction before
// that: on 28 Dec 2026 three of three such "bugs" were the spec's own mistakes. The correction must
// still check every expected value (steps.ts), and a second product failure is reported. The runner and
// the fixer are passed in, so the CLI runs Playwright and a model while the tests use fakes.
import { bugInputOf, type BugInput } from '../bug/agent';
import { triageContextOf } from '../execution/agent';
import type { RunTriage } from '../handoffs';
import { formatTraceSummary, type TraceSummary } from '../trace/summary';
import { triage, type TriageOptions, type TriageVerdict } from '../triage/agent';
import { firstLine } from '../triage/context';

/** What one run of the spec reported. Evidence paths are as the runner kept them. */
export interface SpecRunResult {
  status: 'passed' | 'failed';
  error?: string;
  evidence: RunTriage['evidence'] & { video?: string };
  trace?: TraceSummary;
  /** What the page showed when the test failed: the accessibility tree from Playwright's error context. */
  page?: string;
  durationMs?: number;
  /**
   * A setup step failed before the spec's own test ran (a sign-in, a missing browser), or the site's
   * health check failed and the test was skipped, so the run says nothing about the spec and there is nothing in it to fix.
   */
  blocked?: boolean;
}

/** Runs the spec's code once and reports the one test in it. `attempt` counts from 1. */
export type SpecRunner = (code: string, attempt: number) => Promise<SpecRunResult>;

/**
 * Returns a corrected spec for the errors shown, already through the checks before any run, or
 * undefined when it cannot (no model, or the correction failed its checks).
 */
export type SpecFixer = (code: string, errors: string) => Promise<string | undefined>;

/** What happened on one try, for the evidence pack. */
export interface RunFixTry {
  n: number;
  status: 'passed' | 'failed';
  /** The error's first line, when it failed. */
  error?: string;
  label?: TriageVerdict['label'];
  /** What came next: done, a corrected spec, the same spec again, a bug report, or a stop. */
  action: 'done' | 'fix' | 'rerun' | 'bug' | 'stop';
  evidence: SpecRunResult['evidence'];
}

export interface RunFixResult {
  status: 'passed' | 'bug' | 'stopped';
  /** The spec as it stands at the end: the passing one, or the last one tried. */
  code: string;
  tries: RunFixTry[];
  /** One sentence a person can act on. */
  reason: string;
  /** Triage's verdict on the last failure. */
  verdict?: TriageVerdict;
  /** The bug agent's input, when Triage called the failure a product bug. */
  bug?: BugInput;
}

export interface RunFixOptions {
  /** The spec's path in the framework and its test title, as the run reports them. */
  file: string;
  title: string;
  run: SpecRunner;
  fix: SpecFixer;
  /** Runs in all, the first included. Default 3, the plan's limit. */
  maxTries?: number;
  /** Passed to Triage: a model, memory, a log. Rules only when no model is given. */
  triage?: TriageOptions;
}

/** What to do about an error whose text does not say it. */
function advice(error: string): string[] {
  if (/Element is not an <input>/.test(error))
    return [
      'How to fix it: fill() needs the text box, not the row or text around it. Use the textbox the page shows.',
    ];
  if (error.includes('ms exceeded') && error.includes('waiting for getBy'))
    return [
      'How to fix it: the page has no such element at that moment. If the page below already shows the result, ' +
        'an earlier statement did this too: remove the second one.',
    ];
  return [];
}

/**
 * The spec with an unclear `getByText('Completed')` replaced by the locator Playwright names for the
 * element with exactly that name ("aka getByRole('link', { name: 'Completed' })"). Undefined when the
 * error is another one, or when no one candidate, or more than one, has the name.
 */
export function repairUnclearText(code: string, error: string | undefined): string | undefined {
  const text = /strict mode violation: getByText\('([^']+)'\)/.exec(error ?? '')?.[1];
  if (!text) return undefined;
  const named = [
    ...error!.matchAll(/ aka (getByRole\('\w+', \{ name: '([^']+)'(?:, exact: true)? \}\))$/gm),
  ].filter((m) => m[2] === text);
  if (named.length !== 1) return undefined;
  const fixed = code.replaceAll(`getByText('${text}')`, named[0]![1]!);
  return fixed === code ? undefined : fixed;
}

/** The errors a fixer sees: the run's message, the page as it was, and what the trace says happened. */
export function runErrors(run: SpecRunResult): string {
  const trace = run.trace ? formatTraceSummary(run.trace) : [];
  return [
    ...advice(run.error ?? ''),
    (run.error ?? 'The test failed with no message.').slice(0, 1_500),
    ...(run.page ? ['', 'The page when it failed:', run.page.slice(0, 1_500)] : []),
    ...(trace.length ? ['', 'Trace:', ...trace] : []),
  ]
    .join('\n')
    .slice(0, 4_000);
}

/** Runs the spec, triages each failure, and fixes, reruns or stops, within `maxTries` runs. */
export async function runAndFix(code: string, options: RunFixOptions): Promise<RunFixResult> {
  const maxTries = Math.max(1, options.maxTries ?? 3);
  const tries: RunFixTry[] = [];
  let current = code;
  let verdict: TriageVerdict | undefined;
  for (let n = 1; n <= maxTries; n++) {
    const run = await options.run(current, n);
    if (run.status === 'passed') {
      tries.push({ n, status: 'passed', action: 'done', evidence: run.evidence });
      return { status: 'passed', code: current, tries, reason: `The spec passed in Chromium on try ${n}.` };
    }

    if (run.blocked) {
      tries.push({
        n,
        status: 'failed',
        error: firstLine(run.error),
        action: 'stop',
        evidence: run.evidence,
      });
      return {
        status: 'stopped',
        code: current,
        tries,
        reason: `The spec never ran because the site or a setup step was not working, so nothing was changed: ${firstLine(run.error)}`,
      };
    }

    // Playwright said which element was meant, so no model has to.
    const clear = n < maxTries ? repairUnclearText(current, run.error) : undefined;
    if (clear) {
      tries.push({
        n,
        status: 'failed',
        error: firstLine(run.error),
        label: 'test',
        action: 'fix',
        evidence: run.evidence,
      });
      current = clear;
      continue;
    }

    const failure: RunTriage = {
      runId: `automate-${n}`,
      test: { title: options.title.slice(0, 300), file: options.file.slice(0, 300), project: 'chromium' },
      error: (run.error ?? 'The test failed with no message.').slice(0, 4_000),
      attempts: 1,
      passedOnRetry: 0,
      evidence: run.evidence,
    };
    const ctx = { ...triageContextOf(failure, []), ...(run.trace ? { trace: run.trace } : {}) };
    verdict = await triage(ctx, options.triage);
    const tried = { n, status: 'failed' as const, error: firstLine(run.error), label: verdict.label };

    if (verdict.label === 'product') {
      const fixed = n === 1 && maxTries > 1 ? await options.fix(current, runErrors(run)) : undefined;
      if (fixed && fixed !== current) {
        tries.push({ ...tried, action: 'fix', evidence: run.evidence });
        current = fixed;
        continue;
      }
      tries.push({ ...tried, action: 'bug', evidence: run.evidence });
      return {
        status: 'bug',
        code: current,
        tries,
        verdict,
        bug: bugInputOf(ctx, verdict, run.evidence),
        reason: `Triage called this a product bug: ${verdict.reason}`,
      };
    }
    if (verdict.label === 'environment') {
      tries.push({ ...tried, action: 'stop', evidence: run.evidence });
      return {
        status: 'stopped',
        code: current,
        tries,
        verdict,
        reason: `The site or the browser was not working, so nothing was changed: ${verdict.reason}`,
      };
    }
    if (n === maxTries) {
      tries.push({ ...tried, action: 'stop', evidence: run.evidence });
      break;
    }
    if (verdict.label === 'flaky') {
      // A timing problem may pass as it is; the same spec runs once more before anything changes.
      tries.push({ ...tried, action: 'rerun', evidence: run.evidence });
      continue;
    }
    const fixed = await options.fix(current, runErrors(run));
    if (!fixed) {
      tries.push({ ...tried, action: 'stop', evidence: run.evidence });
      return {
        status: 'stopped',
        code: current,
        tries,
        verdict,
        reason: `The spec failed and could not be corrected: ${firstLine(run.error)}`,
      };
    }
    tries.push({ ...tried, action: 'fix', evidence: run.evidence });
    current = fixed;
  }
  const last = tries.at(-1);
  return {
    status: 'stopped',
    code: current,
    tries,
    ...(verdict ? { verdict } : {}),
    reason: `Still failing after ${tries.length} tries: ${last?.error ?? 'no error message'}`,
  };
}

const ACTION: Record<RunFixTry['action'], string> = {
  done: 'passed',
  fix: 'corrected and run again',
  rerun: 'run again unchanged',
  bug: 'bug report written',
  stop: 'stopped',
};

/** The run as Markdown for the evidence pack: one row per try, then the outcome. */
export function formatRunFix(r: RunFixResult): string {
  const cell = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('|', '\\|');
  const rows = r.tries.map((t) => {
    const evidence = [t.evidence.trace, t.evidence.video, t.evidence.screenshot].filter(Boolean).join(', ');
    return `| ${t.n} | ${t.status} | ${cell(t.error ?? '-')} | ${t.label ?? '-'} | ${ACTION[t.action]} | ${cell(evidence || '-')} |`;
  });
  return [
    `Result: ${r.status}. ${r.reason}`,
    '',
    '| Try | Result | Error | Triage | Next | Evidence |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}
