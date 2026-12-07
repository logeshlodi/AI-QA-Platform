import fs from 'node:fs';
import path from 'node:path';
import type { AllureResult } from './allure';
import { summarize } from './analysis';
import type { StoredRun } from './types';

/**
 * The report hub: one page per run that finds every kind of report the run produced, says which are
 * missing or switched off, links each spec to the reports that cover it, and draws the lineage from
 * specs to runs to reports to artifacts. Every report is copied under the hub with the same navigation
 * bar added to its pages, so a reader can move between them without hunting through folders.
 */

export type ReportStatus = 'present' | 'missing' | 'off';

export interface ReportType {
  /** Unique key; the folder name under the hub, and the name used in AIQA_REPORTS_OFF. */
  id: string;
  title: string;
  /** What it is for, in one line. */
  about: string;
  /**
   * Where it can be, relative to the repository root, best first: an .html file, a folder holding
   * index.html (or any .html), or a .json file for a page the hub renders itself. Empty for reports
   * the hub builds from data (accessibility, test data, agent evals, environment).
   */
  candidates: string[];
  /** Built by the hub from the merged results or the run history rather than found on disk. */
  derived?: 'accessibility' | 'test-data' | 'agent-evals' | 'environment' | 'k6';
  /** The suite whose specs it covers, for the per-spec links; undefined for reports about the whole run. */
  suite?: string;
}

export const REPORT_TYPES: ReportType[] = [
  {
    id: 'allure',
    title: 'Allure (every suite)',
    about: 'Every suite in one report, with categories and history',
    candidates: ['reports/allure/report', 'packages/playwright-framework/allure-report'],
  },
  {
    id: 'playwright-ui',
    title: 'Playwright HTML: UI',
    about: 'Traces, screenshots and steps of the UI suite',
    candidates: ['packages/playwright-framework/playwright-report'],
    suite: 'UI',
  },
  {
    id: 'playwright-api',
    title: 'Playwright HTML: API',
    about: 'Requests and responses of the API suite',
    candidates: ['packages/api-framework/playwright-report'],
    suite: 'API',
  },
  {
    id: 'playwright-data',
    title: 'Playwright HTML: data and messaging',
    about: 'Postgres, MongoDB, Kafka, RabbitMQ and HTTP suites',
    candidates: ['packages/data-framework/playwright-report'],
    suite: 'Data and messaging',
  },
  {
    id: 'playwright-mobile',
    title: 'Playwright HTML: mobile',
    about: 'The Android suite',
    candidates: ['packages/mobile-framework/playwright-report'],
    suite: 'Mobile',
  },
  {
    id: 'playwright-web',
    title: 'Playwright HTML: web app',
    about: 'Sign-in, dashboard, accessibility of the web app',
    candidates: ['apps/web/playwright-report'],
    suite: 'Web app',
  },
  {
    id: 'dashboard',
    title: 'Run history dashboard',
    about: 'Pass rate, duration and flaky tests across recorded runs',
    candidates: ['.aiqa/dashboard'],
  },
  {
    id: 'k6',
    title: 'k6 load test',
    about: 'Thresholds and key numbers of the load test',
    candidates: ['packages/load-tests/results/summary.json'],
    derived: 'k6',
  },
  {
    id: 'k6-dashboard',
    title: 'k6 web dashboard',
    about: "The last load run's request rate, latency and errors over time (k6's own HTML report)",
    candidates: ['packages/load-tests/results/dashboard.html'],
  },
  {
    id: 'lighthouse',
    title: 'Lighthouse',
    about: 'Performance, accessibility and best-practice scores',
    candidates: ['packages/playwright-framework/lighthouse-report'],
    suite: 'UI',
  },
  {
    id: 'accessibility',
    title: 'Accessibility (axe)',
    about: 'Results of the axe checks, by test',
    candidates: [],
    derived: 'accessibility',
  },
  {
    id: 'coverage',
    title: 'Code coverage',
    about: 'Lines and branches the unit tests reach',
    candidates: ['coverage', 'reports/coverage'],
  },
  {
    id: 'mutation',
    title: 'Mutation testing',
    about: 'Which planted bugs the unit tests caught',
    candidates: ['reports/mutation/mutation.html'],
  },
  {
    id: 'agent-evals',
    title: 'Agent evals',
    about: 'Labelled cases each agent got right or wrong',
    candidates: [],
    derived: 'agent-evals',
  },
  {
    id: 'test-data',
    title: 'Test data',
    about: 'The seed behind each data-driven test, to replay a failure',
    candidates: [],
    derived: 'test-data',
  },
  {
    id: 'environment',
    title: 'Environment',
    about: 'Machine, CI system, branch and commit of this run',
    candidates: [],
    derived: 'environment',
  },
];

export interface FoundReport {
  type: ReportType;
  status: ReportStatus;
  /** Repository-relative path of the copy that is used (the newest), when present on disk. */
  source?: string;
  /** The page to open inside `source` (a folder's index.html or its first .html), when it is a folder. */
  entry?: string;
  /** Other copies found for the same report: older or stale, listed so they can be cleaned up. */
  duplicates: string[];
  /** Why it is missing or off, for the reader. */
  note?: string;
}

/** Report ids switched off for this run: AIQA_REPORTS_OFF=coverage,mutation. */
export const reportsOff = (env: NodeJS.ProcessEnv = process.env) =>
  new Set(
    (env.AIQA_REPORTS_OFF ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

/** The page a found path opens: the file itself, a folder's index.html, or its first .html. */
export function entryOf(abs: string): string | undefined {
  if (!fs.existsSync(abs)) return undefined;
  if (fs.statSync(abs).isFile()) return abs;
  const index = path.join(abs, 'index.html');
  if (fs.existsSync(index)) return index;
  const html = fs
    .readdirSync(abs)
    .filter((f) => f.endsWith('.html'))
    .sort()[0];
  return html ? path.join(abs, html) : undefined;
}

export interface HubData {
  /** Merged Allure results (reports/allure/results), for per-spec links, accessibility and seeds. */
  results: AllureResult[];
  runs: StoredRun[];
}

/**
 * Which reports exist for this run. A report switched off is "off", not "missing"; a derived report
 * is present when its data is; when a report is found in several places the newest is used and the
 * rest are listed as duplicates.
 */
export function findReports(
  root: string,
  data: HubData,
  off = reportsOff(),
  types = REPORT_TYPES,
): FoundReport[] {
  return types.map((type) => {
    if (off.has(type.id))
      return { type, status: 'off', duplicates: [], note: 'switched off (AIQA_REPORTS_OFF)' };
    const found = type.candidates
      .map((c) => ({ c, entry: entryOf(path.join(root, c)) }))
      .filter((x): x is { c: string; entry: string } => Boolean(x.entry))
      .sort((a, b) => fs.statSync(b.entry).mtimeMs - fs.statSync(a.entry).mtimeMs);
    const duplicates = found.slice(1).map((x) => x.c);
    const derivedPresent =
      type.derived === 'environment' ||
      (type.derived === 'accessibility' && accessibilityResults(data.results).length > 0) ||
      (type.derived === 'test-data' && seedsOf(data.results).length > 0) ||
      (type.derived === 'agent-evals' && data.runs.some((r) => r.run.suite.startsWith('agents')));
    if (found.length) {
      const best = found[0]!;
      const abs = path.join(root, best.c);
      const entry = fs.statSync(abs).isDirectory()
        ? path.relative(abs, best.entry).replaceAll('\\', '/')
        : path.basename(abs);
      return { type, status: 'present', source: best.c, entry, duplicates };
    }
    if (derivedPresent) return { type, status: 'present', duplicates };
    return {
      type,
      status: 'missing',
      duplicates,
      note: type.derived ? 'no data for it in this run' : 'not produced by this run',
    };
  });
}

const label = (r: AllureResult, name: string) => r.labels?.find((l) => l.name === name)?.value;

/** The results of axe checks: tests in accessibility specs, or tagged a11y. */
export const accessibilityResults = (results: AllureResult[]) =>
  results.filter((r) =>
    /a11y|accessib/i.test(
      `${label(r, 'suite') ?? ''} ${r.fullName ?? ''} ${
        r.labels
          ?.filter((l) => l.name === 'tag')
          .map((l) => l.value)
          .join(' ') ?? ''
      }`,
    ),
  );

/** Seeds recorded by data-driven tests (AIQA_SEED=n), with the test that used each. */
export function seedsOf(
  results: AllureResult[],
): { test: string; suite: string; seed: string; status: string }[] {
  return results.flatMap((r) => {
    const m = /AIQA_SEED=(\d+)/.exec(JSON.stringify(r));
    return m ? [{ test: r.name, suite: label(r, 'parentSuite') ?? '', seed: m[1]!, status: r.status }] : [];
  });
}

export interface SpecRow {
  suite: string;
  spec: string;
  tests: number;
  passed: number;
  failed: number;
  skipped: number;
  /** Report ids that cover this spec. */
  reports: string[];
}

/** One row per spec file of every suite, with the reports that hold its results. */
export function specRows(results: AllureResult[], found: FoundReport[]): SpecRow[] {
  const present = new Set(found.filter((f) => f.status === 'present').map((f) => f.type.id));
  const rows = new Map<string, SpecRow>();
  for (const r of results) {
    const suite = label(r, 'parentSuite') ?? 'Other';
    const spec = label(r, 'suite') ?? r.fullName?.split('#')[0] ?? r.name;
    const key = `${suite}\u0000${spec}`;
    const row = rows.get(key) ?? { suite, spec, tests: 0, passed: 0, failed: 0, skipped: 0, reports: [] };
    row.tests += 1;
    if (r.status === 'passed') row.passed += 1;
    else if (r.status === 'skipped') row.skipped += 1;
    else row.failed += 1;
    rows.set(key, row);
  }
  for (const row of rows.values()) {
    row.reports = REPORT_TYPES.filter(
      (t) =>
        present.has(t.id) &&
        (t.id === 'allure' ||
          t.suite === row.suite ||
          (t.id === 'accessibility' && /a11y|accessib/i.test(row.spec)) ||
          (t.id === 'lighthouse' && /lighthouse/i.test(row.spec)) ||
          (t.id === 'k6' && row.suite === 'Load (k6)') ||
          (t.id === 'agent-evals' && row.suite.startsWith('Agent'))),
    ).map((t) => t.id);
  }
  return [...rows.values()].sort((a, b) => a.suite.localeCompare(b.suite) || a.spec.localeCompare(b.spec));
}

export interface Lineage {
  nodes: { id: string; kind: 'spec' | 'run' | 'report' | 'artifact'; label: string }[];
  edges: [string, string][];
}

/**
 * Spec → run → report → artifact. Specs are grouped by suite (one node per suite's specs, with the
 * count) so the graph stays readable; runs are the latest recorded run of each suite; artifacts are
 * the kinds of attachment the results carry (traces, videos, screenshots, logs).
 */
export function lineage(results: AllureResult[], runs: StoredRun[], found: FoundReport[]): Lineage {
  const nodes: Lineage['nodes'] = [];
  const edges: Lineage['edges'] = [];
  const suites = [...new Set(results.map((r) => label(r, 'parentSuite') ?? 'Other'))].sort((a, b) =>
    a.localeCompare(b),
  );
  const present = found.filter((f) => f.status === 'present');
  const historyName: Record<string, string> = {
    UI: 'ui',
    API: 'api',
    'Data and messaging': 'data',
    Mobile: 'mobile',
    'Load (k6)': 'load',
    'Agent evals': 'agents',
  };
  for (const suite of suites) {
    const specs = new Set(
      results.filter((r) => (label(r, 'parentSuite') ?? 'Other') === suite).map((r) => label(r, 'suite')),
    );
    nodes.push({
      id: `spec:${suite}`,
      kind: 'spec',
      label: `${suite}: ${specs.size} spec${specs.size === 1 ? '' : 's'}`,
    });
    const latest = runs.filter((r) => r.run.suite === historyName[suite]).at(-1);
    const runId = `run:${suite}`;
    nodes.push({
      id: runId,
      kind: 'run',
      label: latest ? `${suite} run ${summarize(latest).passRate}% green` : `${suite} run`,
    });
    edges.push([`spec:${suite}`, runId]);
    const hasA11y = accessibilityResults(results).some((r) => (label(r, 'parentSuite') ?? 'Other') === suite);
    for (const f of present)
      if (
        f.type.id === 'allure' ||
        f.type.suite === suite ||
        (f.type.id === 'k6' && suite === 'Load (k6)') ||
        (f.type.id === 'agent-evals' && suite.startsWith('Agent')) ||
        (f.type.id === 'accessibility' && hasA11y)
      )
        edges.push([runId, `report:${f.type.id}`]);
  }
  for (const f of present) nodes.push({ id: `report:${f.type.id}`, kind: 'report', label: f.type.title });
  const kinds: [string, RegExp][] = [
    ['traces', /trace/i],
    ['videos', /video/i],
    ['screenshots', /screenshot|(?:\.png$)/i],
    ['service logs', /log lines|api-calls/i],
  ];
  const attachments = results.flatMap((r) => [
    ...(r.attachments ?? []),
    ...(r.steps ?? []).flatMap((s) => s.attachments ?? []),
  ]);
  for (const [name, re] of kinds) {
    const n = attachments.filter((a) => re.test(a.name) || re.test(a.source)).length;
    if (!n || !present.some((f) => f.type.id === 'allure')) continue;
    nodes.push({ id: `artifact:${name}`, kind: 'artifact', label: `${n} ${name}` });
    edges.push(['report:allure', `artifact:${name}`]);
  }
  // Only edges between nodes that exist (a report switched off has no node).
  const ids = new Set(nodes.map((n) => n.id));
  return { nodes, edges: edges.filter(([a, b]) => ids.has(a) && ids.has(b)) };
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The lineage as an SVG: four columns, left to right. */
export function lineageSvg(l: Lineage): string {
  const cols: Lineage['nodes'][number]['kind'][] = ['spec', 'run', 'report', 'artifact'];
  const W = 230;
  const H = 34;
  const GAP = 10;
  const pos = new Map<string, { x: number; y: number }>();
  let rows = 0;
  cols.forEach((kind, c) => {
    const inCol = l.nodes.filter((n) => n.kind === kind);
    inCol.forEach((n, i) => pos.set(n.id, { x: 10 + c * (W + 60), y: 30 + i * (H + GAP) }));
    rows = Math.max(rows, inCol.length);
  });
  const width = 10 + cols.length * (W + 60);
  const height = 40 + rows * (H + GAP);
  const lines = l.edges
    .map(([a, b]) => {
      const p = pos.get(a)!;
      const q = pos.get(b)!;
      return `<path d="M${p.x + W},${p.y + H / 2} C${p.x + W + 30},${p.y + H / 2} ${q.x - 30},${q.y + H / 2} ${q.x},${q.y + H / 2}" class="edge"/>`;
    })
    .join('');
  const boxes = l.nodes
    .map((n) => {
      const p = pos.get(n.id)!;
      return `<g class="node ${n.kind}"><rect x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="6"/><text x="${p.x + 10}" y="${p.y + 21}">${esc(n.label.length > 32 ? `${n.label.slice(0, 31)}…` : n.label)}</text></g>`;
    })
    .join('');
  const heads = cols
    .map(
      (k, c) =>
        `<text class="head" x="${10 + c * (W + 60)}" y="18">${['Specs', 'Runs', 'Reports', 'Artifacts'][c]}</text>`,
    )
    .join('');
  return `<svg role="img" aria-labelledby="lineage-title" viewBox="0 0 ${width} ${height}" width="100%"><title id="lineage-title">Lineage: specs to runs to reports to artifacts</title>${heads}${lines}${boxes}</svg>`;
}

/** The navigation bar every page of the hub carries, links relative to `depth` folders below the hub. */
export function navBar(found: FoundReport[], depth: number, current?: string): string {
  const up = '../'.repeat(depth);
  const links = found
    .filter((f) => f.status === 'present')
    .map(
      (f) =>
        `<a href="${up}r/${f.type.id}/${hubEntryName(f)}"${f.type.id === current ? ' aria-current="page"' : ''}>${esc(f.type.title)}</a>`,
    )
    .join('');
  return `<nav id="aiqa-hub-nav" aria-label="Reports of this run" style="position:sticky;top:0;z-index:2147483647;display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;padding:6px 12px;background:#14213d;color:#fff;font:13px/1.4 system-ui,sans-serif"><a href="${up}index.html" style="font-weight:700">Report hub</a>${links}<style>#aiqa-hub-nav a{color:#fff;text-decoration:none}#aiqa-hub-nav a:hover,#aiqa-hub-nav a[aria-current]{text-decoration:underline}</style></nav>`;
}

/** The file name of a report's entry page inside the hub copy. */
export function hubEntryName(f: FoundReport): string {
  return f.type.derived || !f.entry ? 'index.html' : f.entry;
}

/** Adds the navigation bar right after <body>, replacing an older one; pages without a body get it first. */
export function injectNav(html: string, nav: string): string {
  // String search, not a lazy regex: linear on any input.
  const start = html.indexOf('<nav id="aiqa-hub-nav"');
  const end = start < 0 ? -1 : html.indexOf('</nav>', start);
  const cleaned = end < 0 ? html : html.slice(0, start) + html.slice(end + '</nav>'.length);
  const at = /<body[^<>]*>/i.exec(cleaned);
  return at
    ? cleaned.slice(0, at.index + at[0].length) + nav + cleaned.slice(at.index + at[0].length)
    : nav + cleaned;
}
