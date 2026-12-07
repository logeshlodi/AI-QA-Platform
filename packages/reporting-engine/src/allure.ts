import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { StoredRun } from './types';
import { uxScorecardHtml, writeUxScorecard, type UxScorecard } from './ux-scorecard';

/**
 * One Allure report for every suite. Playwright suites (UI, API, data, mobile, web app) and the
 * contract tests write Allure results themselves; the k6 load test and the agent evals do not, so
 * they are converted here. Every result is labelled with the suite it came from (parentSuite), and a
 * result whose test sent correlation ids gets links to its log lines in Loki and its trace in Tempo.
 */

export interface AllureLabel {
  name: string;
  value: string;
}
export interface AllureLink {
  name?: string;
  url: string;
  type?: string;
}
export interface AllureAttachment {
  name: string;
  source: string;
  type?: string;
}
export interface AllureStep {
  attachments?: AllureAttachment[];
  steps?: AllureStep[];
}
export interface AllureResult extends AllureStep {
  uuid: string;
  historyId?: string;
  testCaseId?: string;
  name: string;
  fullName?: string;
  status: 'passed' | 'failed' | 'broken' | 'skipped' | 'unknown';
  statusDetails?: { message?: string; trace?: string; flaky?: boolean };
  stage?: string;
  start?: number;
  stop?: number;
  labels?: AllureLabel[];
  links?: AllureLink[];
  parameters?: { name: string; value: string }[];
}

/** Where each suite writes its Allure results, relative to the repository root. */
export const ALLURE_SOURCES = [
  { suite: 'UI', dir: 'packages/playwright-framework/allure-results' },
  { suite: 'API', dir: 'packages/api-framework/allure-results' },
  { suite: 'Data and messaging', dir: 'packages/data-framework/allure-results' },
  { suite: 'Mobile', dir: 'packages/mobile-framework/allure-results' },
  { suite: 'Web app', dir: 'apps/web/allure-results' },
  { suite: 'Contract', dir: 'packages/contract-tests/allure-results' },
] as const;

/** Run-history suites with no Allure output of their own, and the name they get in the report. */
export const HISTORY_SUITES: Record<string, string> = {
  agents: 'Agent evals',
  'agents-quality': 'Agent quality (judged)',
  'kit-evals': 'Assistant kit evals (skills and prompts)',
  load: 'Load (k6)',
};

const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 32);

/** Sets a label, replacing any with the same name. */
export function setLabel(result: AllureResult, name: string, value: string): AllureResult {
  result.labels = [...(result.labels ?? []).filter((l) => l.name !== name), { name, value }];
  return result;
}

/** Every attachment of a result, its steps' included. */
export function attachmentsOf(step: AllureStep): AllureAttachment[] {
  return [...(step.attachments ?? []), ...(step.steps ?? []).flatMap(attachmentsOf)];
}

export interface Correlation {
  requestId: string;
  traceId: string;
}

/** Grafana Explore links for one test: its log lines by request id (Loki), its trace by id (Tempo). */
export function observabilityLinks(c: Correlation, grafanaUrl: string): AllureLink[] {
  const explore = (datasource: string, query: Record<string, unknown>) =>
    `${grafanaUrl.replace(/\/$/, '')}/explore?schemaVersion=1&orgId=1&panes=${encodeURIComponent(
      JSON.stringify({
        a: {
          datasource,
          queries: [{ refId: 'A', datasource: { uid: datasource }, ...query }],
          range: { from: 'now-7d', to: 'now' },
        },
      }),
    )}`;
  return [
    {
      name: `Logs for ${c.requestId} (Loki)`,
      url: explore('loki', { expr: `{app="order-service"} |= "${c.requestId}"` }),
      type: 'link',
    },
    {
      name: `Trace ${c.traceId.slice(0, 8)}… (Tempo)`,
      url: explore('tempo', { queryType: 'traceql', query: c.traceId }),
      type: 'link',
    },
  ];
}

/** Reads the correlation.json a test attached (see @aiqa/shared testCorrelation), if any. */
export function correlationOf(result: AllureResult, resultsDir: string): Correlation | undefined {
  const a = attachmentsOf(result).find((x) => x.name === 'correlation.json');
  if (!a) return undefined;
  try {
    const c = JSON.parse(fs.readFileSync(path.join(resultsDir, a.source), 'utf8')) as Partial<Correlation> & {
      calls?: number;
    };
    // A test that made no calls has nothing in the logs to look at.
    return c.requestId && c.traceId && c.calls !== 0
      ? { requestId: c.requestId, traceId: c.traceId }
      : undefined;
  } catch {
    return undefined;
  }
}

/** k6's --summary-export: each metric's thresholds map an expression to whether it was crossed. */
interface K6Summary {
  metrics: Record<
    string,
    { thresholds?: Record<string, boolean | { ok: boolean }> } & Record<string, unknown>
  >;
}

/** One Allure result per k6 threshold, failed when the threshold was crossed. */
export function k6ToAllure(summary: K6Summary, startedAt: number, profile = 'load'): AllureResult[] {
  const out: AllureResult[] = [];
  for (const [metric, data] of Object.entries(summary.metrics)) {
    for (const [expression, value] of Object.entries(data.thresholds ?? {})) {
      const crossed = typeof value === 'boolean' ? value : !value.ok;
      const name = `${metric} ${expression}`;
      out.push({
        uuid: randomUUID(),
        historyId: sha(`k6:${name}`),
        testCaseId: sha(`k6:${name}`),
        name,
        fullName: `packages/load-tests/scripts/order-flow.js#${name}`,
        status: crossed ? 'failed' : 'passed',
        statusDetails: crossed ? { message: `k6 threshold crossed: ${name}` } : undefined,
        stage: 'finished',
        start: startedAt,
        stop: startedAt,
        labels: [
          { name: 'parentSuite', value: HISTORY_SUITES.load! },
          { name: 'suite', value: `order flow, ${profile} profile` },
          { name: 'layer', value: 'performance' },
          { name: 'framework', value: 'k6' },
        ],
      });
    }
  }
  return out;
}

/** The results of a run from the run history (agent evals, a k6 run without its summary), as Allure results. */
export function historyRunToAllure(stored: StoredRun, parentSuite: string): AllureResult[] {
  const start = Date.parse(stored.run.startedAt);
  // Only the last attempt of each test is the result; earlier ones are its retries.
  const last = new Map<string, StoredRun['results'][number]>();
  for (const r of stored.results) if ((last.get(r.testId)?.retry ?? -1) < r.retry) last.set(r.testId, r);
  return [...last.values()].map((r) => ({
    uuid: randomUUID(),
    historyId: sha(`${stored.run.suite}:${r.testId}`),
    testCaseId: sha(`${stored.run.suite}:${r.testId}`),
    name: r.title,
    fullName: `${r.file}#${r.title}`,
    status: r.status === 'passed' ? 'passed' : r.status === 'skipped' ? 'skipped' : 'failed',
    statusDetails: {
      ...(r.errorMessage ? { message: r.errorMessage } : {}),
      ...(r.retry > 0 && r.status === 'passed' ? { flaky: true } : {}),
    },
    stage: 'finished',
    start,
    stop: start + r.durationMs,
    labels: [
      { name: 'parentSuite', value: parentSuite },
      { name: 'suite', value: r.project },
      { name: 'layer', value: stored.run.suite },
    ],
    parameters: Object.entries(r.metrics ?? {}).map(([name, value]) => ({ name, value: String(value) })),
  }));
}

export interface MergeOptions {
  root: string;
  /** Where the merged results go; emptied first. */
  outDir: string;
  /** Latest run of each suite from the run history, for HISTORY_SUITES. */
  historyRuns?: StoredRun[];
  /**
   * Only history runs younger than this count as part of this run (default 24 hours): an agent eval
   * from last week is not this run's result. AIQA_ALLURE_HISTORY_MAX_AGE_HOURS changes it.
   */
  historyMaxAgeMs?: number;
  /** The time "now" is measured from; tests set it. */
  now?: number;
  /** k6's summary-export file, if the load test ran. */
  k6Summary?: string;
  grafanaUrl?: string;
  /**
   * Log files of the services under test (`docker compose logs order-service`, one JSON object per
   * line). A correlated test gets the lines with its request id attached, so a failure can be read
   * next to what the service did, even where there is no Loki.
   */
  serviceLogs?: string[];
  /** Where the UX scorecard (from every `ux` test's findings) is written; none when no ux test ran. */
  uxScorecardFile?: string;
}

export interface MergeSummary {
  suites: { suite: string; results: number; source: string }[];
  /** Tests given Loki and Tempo links. */
  links: number;
  /** Tests given the service's own log lines as an attachment. */
  logs: number;
  /** The UX scorecard, when ux tests ran. */
  ux?: UxScorecard;
}

/** The lines of the logs that mention a request id, in order. */
export function linesFor(requestId: string, logs: readonly string[]): string[] {
  return logs.filter((line) => line.includes(requestId));
}

/**
 * Copies every suite's Allure results into one folder, labelled by suite, adds the converted k6 and
 * history results and the Loki/Tempo links, and returns what it found. Suites that did not run are
 * left out, not reported as empty.
 */
export function mergeAllureResults(o: MergeOptions): MergeSummary {
  fs.rmSync(o.outDir, { recursive: true, force: true });
  fs.mkdirSync(o.outDir, { recursive: true });
  const summary: MergeSummary = { suites: [], links: 0, logs: 0 };
  const grafana = o.grafanaUrl ?? 'http://localhost:30300';
  const logLines = (o.serviceLogs ?? [])
    .filter((f) => fs.existsSync(f))
    .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
    .filter((l) => l.includes('requestId'));

  for (const source of ALLURE_SOURCES) {
    const dir = path.join(o.root, source.dir);
    if (!fs.existsSync(dir)) continue;
    let count = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = entry.name;
      const from = path.join(dir, file);
      if (!file.endsWith('-result.json')) {
        // Attachments and containers keep their (unique) names; results point at them by name.
        fs.copyFileSync(from, path.join(o.outDir, file));
        continue;
      }
      const result = JSON.parse(fs.readFileSync(from, 'utf8')) as AllureResult;
      // Playwright puts the project (browser, device) in parentSuite; keep it as its own label.
      const project = result.labels?.find((l) => l.name === 'parentSuite')?.value;
      if (project) setLabel(result, 'project', project);
      setLabel(result, 'parentSuite', source.suite);
      const c = correlationOf(result, dir);
      if (c) {
        result.links = [...(result.links ?? []), ...observabilityLinks(c, grafana)];
        summary.links += 1;
        const lines = linesFor(c.requestId, logLines);
        if (lines.length) {
          const source = `${result.uuid}-service-log-attachment.txt`;
          fs.writeFileSync(path.join(o.outDir, source), `${lines.join('\n')}\n`);
          result.attachments = [
            ...(result.attachments ?? []),
            { name: `order-service log lines for ${c.requestId}`, source, type: 'text/plain' },
          ];
          summary.logs += 1;
        }
      }
      fs.writeFileSync(path.join(o.outDir, file), JSON.stringify(result));
      count += 1;
    }
    if (count) summary.suites.push({ suite: source.suite, results: count, source: source.dir });
  }

  const converted: { suite: string; source: string; results: AllureResult[] }[] = [];
  if (o.k6Summary && fs.existsSync(o.k6Summary)) {
    const results = k6ToAllure(
      JSON.parse(fs.readFileSync(o.k6Summary, 'utf8')) as K6Summary,
      fs.statSync(o.k6Summary).mtimeMs,
    );
    if (results.length) {
      converted.push({
        suite: HISTORY_SUITES.load!,
        source: path.relative(o.root, o.k6Summary).replaceAll('\\', '/'),
        results,
      });
    }
  }
  for (const [suite, name] of Object.entries(HISTORY_SUITES)) {
    // k6 counts only from this run's summary: the history's last load run may be from another build.
    if (suite === 'load') continue;
    const since = (o.now ?? Date.now()) - (o.historyMaxAgeMs ?? 24 * 3_600_000);
    const latest = (o.historyRuns ?? [])
      .filter((r) => r.run.suite === suite && Date.parse(r.run.startedAt) >= since)
      .at(-1);
    if (latest)
      converted.push({
        suite: name,
        source: `run history, run ${latest.run.id}`,
        results: historyRunToAllure(latest, name),
      });
  }
  for (const c of converted) {
    for (const r of c.results)
      fs.writeFileSync(path.join(o.outDir, `${r.uuid}-result.json`), JSON.stringify(r));
    summary.suites.push({ suite: c.suite, results: c.results.length, source: c.source });
  }
  const ux = writeUxScorecard(
    o.outDir,
    readAllureResults(o.outDir),
    o.uxScorecardFile ?? path.join(o.root, '.aiqa', 'ux-scorecard.json'),
  );
  if (ux) {
    summary.ux = ux;
    const uuid = randomUUID();
    const source = `${uuid}-ux-scorecard-attachment.html`;
    fs.writeFileSync(path.join(o.outDir, source), uxScorecardHtml(ux));
    const failed = ux.surfaces.some((s) => s.newFindings.length);
    const scorecard: AllureResult = {
      uuid,
      historyId: sha('ux-scorecard'),
      testCaseId: sha('ux-scorecard'),
      name: `UX scorecard: ${ux.score}%`,
      fullName: 'UX scorecard',
      status: failed ? 'failed' : 'passed',
      statusDetails: failed ? { message: 'New UX findings: see the scorecard attachment' } : undefined,
      stage: 'finished',
      start: Date.parse(ux.generatedAt),
      stop: Date.parse(ux.generatedAt),
      labels: [
        { name: 'parentSuite', value: 'UX scorecard' },
        { name: 'suite', value: 'UX' },
      ],
      parameters: ux.surfaces.map((s) => ({ name: s.surface, value: `${s.score}%` })),
      attachments: [{ name: 'UX scorecard', source, type: 'text/html' }],
    };
    fs.writeFileSync(path.join(o.outDir, `${uuid}-result.json`), JSON.stringify(scorecard));
    summary.suites.push({ suite: 'UX scorecard', results: 1, source: 'ux tests' });
  }
  return summary;
}

/** Reads every merged result in a folder. */
export function readAllureResults(dir: string): AllureResult[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('-result.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as AllureResult);
}

/** The categories in a generated report (widgets/categories.json) with how many tests each holds. */
export function reportCategories(reportDir: string): { name: string; tests: number }[] {
  const file = path.join(reportDir, 'widgets', 'categories.json');
  if (!fs.existsSync(file)) return [];
  const widget = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    nodes?: Record<string, { type: string; name: string; childrenIds?: string[] }>;
  };
  return Object.values(widget.nodes ?? {})
    .filter((n) => n.type === 'category')
    .map((n) => ({ name: n.name, tests: n.childrenIds?.length ?? 0 }));
}

/**
 * A short Markdown summary of the report for the CI system's summary page (GitHub's job summary,
 * Azure DevOps' Summary tab): results by suite, then failures by category.
 */
export function allureSummaryMarkdown(
  results: AllureResult[],
  categories: { name: string; tests: number }[],
  where: string,
): string {
  const bySuite = new Map<string, { passed: number; failed: number; broken: number; skipped: number }>();
  // A retried test has a result per attempt: count each test once, by its last attempt.
  const last = new Map<string, AllureResult>();
  for (const r of results) {
    const key = r.historyId ?? r.uuid;
    const seen = last.get(key);
    if (!seen || (r.stop ?? 0) >= (seen.stop ?? 0)) last.set(key, r);
  }
  for (const r of last.values()) {
    const suite = r.labels?.find((l) => l.name === 'parentSuite')?.value ?? 'Other';
    const row = bySuite.get(suite) ?? { passed: 0, failed: 0, broken: 0, skipped: 0 };
    if (r.status === 'passed') row.passed += 1;
    else if (r.status === 'skipped' || r.status === 'unknown') row.skipped += 1;
    else row[r.status] += 1;
    bySuite.set(suite, row);
  }
  const rows = [...bySuite.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([s, r]) => `| ${s} | ${r.passed} | ${r.failed + r.broken} | ${r.skipped} |`);
  const failedTotal = [...bySuite.values()].reduce((n, r) => n + r.failed + r.broken, 0);
  const cats = categories.filter((c) => c.tests > 0).map((c) => `| ${c.name} | ${c.tests} |`);
  return [
    `### Allure report: ${last.size} tests, ${failedTotal} failed`,
    '',
    '| Suite | Passed | Failed | Skipped |',
    '| --- | ---: | ---: | ---: |',
    ...rows,
    '',
    ...(cats.length ? ['| Failure category | Tests |', '| --- | ---: |', ...cats, ''] : ['No failures.', '']),
    `The full report, with history, traces and the service's log lines: ${where}.`,
    '',
  ].join('\n');
}
