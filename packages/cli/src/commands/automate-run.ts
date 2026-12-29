// `aiqa automate --generate --run`: the Chromium run behind run-and-fix (Phase 11, Sprint A4), and
// with --browsers the runs in Firefox and WebKit once Chromium passed (Phase 12, I8). It puts
// the generated spec in the framework only while it runs, runs it in Chromium with a trace for every
// try, and reads the one test back from Playwright's JSON report. The trace, video and screenshot
// stay under the case's .aiqa folder as evidence, which the agents may write without asking (ADR 0014).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { readTraceSummary, type SpecRunner, type SpecRunResult } from '@aiqa/ai-agents';

const attachmentSchema = z.object({ name: z.string(), path: z.string().optional() });
const annotationSchema = z.object({ type: z.string(), description: z.string().optional() });
const resultSchema = z.object({
  status: z.string(),
  duration: z.number().optional(),
  error: z.object({ message: z.string().optional() }).optional(),
  errors: z.array(z.object({ message: z.string().optional() })).optional(),
  attachments: z.array(attachmentSchema).optional(),
  annotations: z.array(annotationSchema).optional(),
});
const reportSpecSchema = z.object({
  title: z.string(),
  file: z.string(),
  tests: z.array(
    z.object({
      projectName: z.string().optional(),
      results: z.array(resultSchema),
      annotations: z.array(annotationSchema).optional(),
    }),
  ),
});
type ReportSpec = z.infer<typeof reportSpecSchema>;
interface ReportSuite {
  specs?: ReportSpec[];
  suites?: ReportSuite[];
}
const reportSuiteSchema: z.ZodType<ReportSuite> = z.lazy(() =>
  z.object({ specs: z.array(reportSpecSchema).optional(), suites: z.array(reportSuiteSchema).optional() }),
);
const reportSchema = z.object({
  suites: z.array(reportSuiteSchema).default([]),
  errors: z.array(z.object({ message: z.string().optional() })).optional(),
});

function specsOf(suites: readonly ReportSuite[]): ReportSpec[] {
  return suites.flatMap((s) => [...(s.specs ?? []), ...specsOf(s.suites ?? [])]);
}

/**
 * The one generated test's result from Playwright's JSON report. `specFile` is the spec's path in the
 * framework; `rel` turns an attachment's path into the one the evidence pack shows. A run that never
 * reached the test (a setup project failed, the file did not compile) is a failure with that reason.
 */
export function specRunFromReport(
  json: string,
  specFile: string,
  rel: (file: string) => string = (f) => f,
): SpecRunResult {
  let report: z.infer<typeof reportSchema>;
  try {
    report = reportSchema.parse(JSON.parse(json));
  } catch {
    return { status: 'failed', error: 'Playwright gave no report that could be read.', evidence: {} };
  }
  const name = specFile.replaceAll('\\', '/');
  // The report names files from the test folder (generated/automate/x.spec.ts); the whole last part must match.
  const mine = specsOf(report.suites).filter((s) => {
    const file = s.file.replaceAll('\\', '/');
    return name === file || name.endsWith(`/${file}`);
  });
  const results = mine.flatMap((s) => s.tests.flatMap((t) => t.results));
  if (!results.length) {
    // Nothing of ours ran: say what stopped it, from the other tests or the report's own errors.
    const others = specsOf(report.suites)
      .flatMap((s) => s.tests.flatMap((t) => t.results.map((r) => ({ spec: s.title, r }))))
      .filter(({ r }) => r.status !== 'passed' && r.status !== 'skipped');
    const setup = others.map(({ spec, r }) => `${spec}: ${r.error?.message ?? r.status}`)[0];
    const why =
      setup ?? report.errors?.map((e) => e.message).find(Boolean) ?? 'no test from the spec was reported';
    // A failed setup test blocked the run; a report-level error (the file did not load) is the spec's own.
    return {
      status: 'failed',
      error: `The spec did not run. ${why}`,
      evidence: {},
      ...(setup ? { blocked: true } : {}),
    };
  }
  // The fixtures skip a test whose site failed its health check. Read as a failure, a laptop without a
  // network got a product bug report about the booking API (29 Dec 2026).
  if (results.every((r) => r.status === 'skipped')) {
    const tests = mine.flatMap((s) => s.tests);
    const notes = [...tests, ...results].flatMap((t) => t.annotations ?? []);
    const why = notes.find((n) => n.type === 'skip')?.description ?? 'it gave no reason';
    return {
      status: 'failed',
      error: `The spec did not run. It was skipped: ${why}`,
      evidence: {},
      blocked: true,
    };
  }
  const failed = results.find((r) => r.status !== 'passed');
  const shown = failed ?? results[0]!;
  const attached = (n: string) => shown.attachments?.find((a) => a.name === n && a.path)?.path;
  const evidence: SpecRunResult['evidence'] = {};
  const trace = attached('trace');
  const video = attached('video');
  const screenshot = attached('screenshot');
  if (trace) evidence.trace = rel(trace);
  if (video) evidence.video = rel(video);
  if (screenshot) evidence.screenshot = rel(screenshot);
  // Playwright colours its messages whatever FORCE_COLOR says; to a model the codes are noise.
  const message = stripVTControlCharacters(
    shown.error?.message ?? shown.errors?.map((e) => e.message).find(Boolean) ?? '',
  );
  return {
    status: failed ? 'failed' : 'passed',
    ...(failed ? { error: message || `The test ended as ${failed.status}.` } : {}),
    evidence,
    ...(shown.duration === undefined ? {} : { durationMs: shown.duration }),
  };
}

/** The page's accessibility tree from Playwright's error-context.md: the YAML block under the error. */
export const pageFromErrorContext = (markdown: string): string | undefined =>
  /```yaml\n([\s\S]*?)\n```/.exec(markdown)?.[1];

/** The page as it was when the test failed, from the folder that holds the run's trace. */
function pageAtFailure(trace: string): string | undefined {
  const file = path.join(path.dirname(trace), 'error-context.md');
  return fs.existsSync(file) ? pageFromErrorContext(fs.readFileSync(file, 'utf8')) : undefined;
}

/**
 * Runs the spec in one of the UI framework's browser projects, once per call: the code goes into the
 * framework at `specFile` for the run and comes out again, so a failed try leaves nothing behind in
 * the test folders. Chromium's tries go to runs/try-<n>; another browser's run to runs/<browser>.
 */
export function browserRunner(
  framework: string,
  specFile: string,
  folder: string,
  repoRoot: string,
  project = 'chromium',
): SpecRunner {
  const playwright = require.resolve('@playwright/test/cli', { paths: [framework] });
  return async (code, attempt) => {
    const target = path.join(framework, specFile);
    const out = path.join(folder, 'runs', project === 'chromium' ? `try-${attempt}` : project);
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    const reportFile = path.join(out, 'report.json');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, code);
    try {
      // Retries are off: the loop decides what a failure means. The trace is kept for every try.
      spawnSync(
        process.execPath,
        [
          playwright,
          'test',
          specFile,
          `--project=${project}`,
          '--retries=0',
          '--trace=on',
          '--reporter=json',
          `--output=${out}`,
        ],
        {
          cwd: framework,
          encoding: 'utf8',
          stdio: 'ignore',
          env: { ...process.env, FORCE_COLOR: '0', PLAYWRIGHT_JSON_OUTPUT_NAME: reportFile },
        },
      );
    } finally {
      fs.rmSync(target, { force: true });
    }
    const json = fs.existsSync(reportFile) ? fs.readFileSync(reportFile, 'utf8') : '';
    const run = specRunFromReport(json, specFile, (f) =>
      path.relative(repoRoot, path.resolve(framework, f)).replaceAll('\\', '/'),
    );
    const trace = run.evidence.trace ? path.join(repoRoot, run.evidence.trace) : undefined;
    const summary = trace && fs.existsSync(trace) ? readTraceSummary(trace) : undefined;
    const page = trace && run.status === 'failed' ? pageAtFailure(trace) : undefined;
    return { ...run, ...(summary ? { trace: summary } : {}), ...(page ? { page } : {}) };
  };
}

/** The Chromium runner behind run-and-fix. */
export const chromiumRunner = (
  framework: string,
  specFile: string,
  folder: string,
  repoRoot: string,
): SpecRunner => browserRunner(framework, specFile, folder, repoRoot, 'chromium');
