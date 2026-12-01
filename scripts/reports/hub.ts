// pnpm report:hub: one index for this run's reports, at reports/hub/index.html.
// It copies every report the run produced under reports/hub/r/<id>/ and adds the same navigation bar
// to their pages, builds pages for the reports that come from data (k6, accessibility, test data,
// agent evals, environment), links each spec to the reports covering it, and draws the lineage from
// specs to runs to reports to artifacts. Run it after pnpm report:allure, which it reads.
// AIQA_REPORTS_OFF=coverage,mutation marks reports as switched off rather than missing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  accessibilityResults,
  findReports,
  HISTORY_DIR,
  hubEntryName,
  injectNav,
  lineage,
  lineageSvg,
  navBar,
  openRunHistory,
  pipelineName,
  REPORT_TYPES,
  seedsOf,
  specRows,
  summarize,
  type AllureResult,
  type FoundReport,
} from '@aiqa/reporting-engine';

const ROOT = path.resolve(__dirname, '..', '..');
const HUB = path.join(ROOT, 'reports', 'hub');
const RESULTS = path.join(ROOT, 'reports', 'allure', 'results');

const esc = (s: unknown) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const results: AllureResult[] = fs.existsSync(RESULTS)
  ? fs
      .readdirSync(RESULTS)
      .filter((f) => f.endsWith('-result.json'))
      .map((f) => JSON.parse(fs.readFileSync(path.join(RESULTS, f), 'utf8')) as AllureResult)
  : [];
const history = openRunHistory(HISTORY_DIR);
const runs = history.listRuns(500);
history.close();

const found = findReports(ROOT, { results, runs });
fs.rmSync(HUB, { recursive: true, force: true });
fs.mkdirSync(HUB, { recursive: true });

const STYLE = `<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;color:#1b1b1b}main{max-width:1180px;margin:0 auto;padding:16px 20px 48px}
table{border-collapse:collapse;width:100%;margin:12px 0 28px}th,td{text-align:left;padding:6px 10px;border-bottom:1px solid #ddd;vertical-align:top}
caption{text-align:left;font-weight:700;padding:6px 0}.num{text-align:right}.present{color:#0a6b2e}.missing{color:#9a3412}.off{color:#555}
svg .edge{fill:none;stroke:#8aa0c8;stroke-width:1.5}svg rect{fill:#eef3ff;stroke:#3b5ba5}svg .run rect{fill:#fff7e6;stroke:#b7791f}
svg .report rect{fill:#e9f7ef;stroke:#2f855a}svg .artifact rect{fill:#f5f5f5;stroke:#666}svg text{font:12px system-ui,sans-serif;fill:#1b1b1b}svg .head{font-weight:700}</style>`;
const page = (title: string, body: string, depth: number, current?: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${STYLE}</head><body>${navBar(found, depth, current)}<main><h1>${esc(title)}</h1>${body}</main></body></html>`;
const write = (rel: string, html: string) => {
  fs.mkdirSync(path.dirname(path.join(HUB, rel)), { recursive: true });
  fs.writeFileSync(path.join(HUB, rel), html);
};
const table = (caption: string, head: string[], rows: unknown[][]) =>
  `<table><caption>${esc(caption)}</caption><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`,
    )
    .join('')}</tbody></table>`;

// Reports found on disk: copied in, with the navigation bar on each page at the top of the copy.
for (const f of found.filter((x) => x.status === 'present' && x.source && !x.type.derived)) {
  const from = path.join(ROOT, f.source!);
  const to = path.join(HUB, 'r', f.type.id);
  fs.cpSync(from, fs.statSync(from).isDirectory() ? to : path.join(to, path.basename(from)), {
    recursive: true,
  });
  for (const file of fs.readdirSync(to).filter((x) => x.endsWith('.html')))
    fs.writeFileSync(
      path.join(to, file),
      injectNav(fs.readFileSync(path.join(to, file), 'utf8'), navBar(found, 2, f.type.id)),
    );
}

// Reports built from data.
const derived = (id: string, title: string, body: string) =>
  write(`r/${id}/index.html`, page(title, body, 2, id));
const k6 = found.find((f) => f.type.id === 'k6');
if (k6?.status === 'present' && k6.source) {
  const summary = JSON.parse(fs.readFileSync(path.join(ROOT, k6.source), 'utf8')) as {
    metrics: Record<string, { thresholds?: Record<string, boolean>; [k: string]: unknown }>;
  };
  const rows = Object.entries(summary.metrics).flatMap(([metric, m]) =>
    Object.entries(m.thresholds ?? {}).map(([expr, crossed]) => [
      esc(metric),
      esc(expr),
      crossed ? '<span class="missing">crossed</span>' : '<span class="present">held</span>',
    ]),
  );
  derived('k6', 'k6 load test', table('Thresholds', ['Metric', 'Threshold', 'Result'], rows));
}
const a11y = accessibilityResults(results);
if (a11y.length)
  derived(
    'accessibility',
    'Accessibility (axe)',
    table(
      'Accessibility checks',
      ['Test', 'Suite', 'Result'],
      a11y.map((r) => [
        esc(r.name),
        esc(r.labels?.find((l) => l.name === 'parentSuite')?.value ?? ''),
        esc(r.status),
      ]),
    ),
  );
const seeds = seedsOf(results);
if (seeds.length)
  derived(
    'test-data',
    'Test data',
    `<p>Each data-driven test records its seed. To replay one: <code>AIQA_SEED=&lt;seed&gt; pnpm test:data --grep "&lt;test&gt;"</code>.</p>${table(
      'Seeds by test',
      ['Test', 'Suite', 'Seed', 'Result'],
      seeds.map((s) => [esc(s.test), esc(s.suite), esc(s.seed), esc(s.status)]),
    )}`,
  );
const evals = runs.filter((r) => r.run.suite.startsWith('agents'));
if (evals.length) {
  const latest = new Map(evals.map((r) => [r.run.suite, r]));
  derived(
    'agent-evals',
    'Agent evals',
    [...latest.values()]
      .map((r) =>
        table(
          `${r.run.suite}, ${r.run.startedAt.slice(0, 16).replace('T', ' ')} UTC (${r.run.environment})`,
          ['Agent', 'Result', 'Numbers'],
          r.results.map((x) => [
            esc(x.title),
            esc(x.status),
            esc(
              Object.entries(x.metrics ?? {})
                .map(([k, v]) => `${k} ${v}`)
                .join(', '),
            ),
          ]),
        ),
      )
      .join(''),
  );
}
const env = {
  'CI system': pipelineName(),
  Branch: process.env.GITHUB_REF_NAME ?? process.env.BRANCH_NAME ?? process.env.BUILD_SOURCEBRANCHNAME ?? '',
  Commit: (process.env.GITHUB_SHA ?? process.env.GIT_COMMIT ?? process.env.BUILD_SOURCEVERSION ?? '').slice(
    0,
    7,
  ),
  Build:
    process.env.GITHUB_RUN_NUMBER ?? process.env.BUILD_NUMBER ?? process.env.BUILD_BUILDNUMBER ?? 'local',
  Node: process.version,
  OS: `${os.type()} ${os.release()} (${os.arch()})`,
  'Generated at': new Date().toISOString(),
};
derived(
  'environment',
  'Environment',
  table(
    'This run',
    ['Name', 'Value'],
    Object.entries(env).map(([k, v]) => [esc(k), esc(v || 'not set')]),
  ),
);

// The index.
const link = (f: FoundReport) => `<a href="r/${f.type.id}/${hubEntryName(f)}">${esc(f.type.title)}</a>`;
const reportRows = found.map((f) => [
  f.status === 'present' ? link(f) : esc(f.type.title),
  `<span class="${f.status}">${f.status}</span>${f.note ? ` (${esc(f.note)})` : ''}`,
  esc(f.type.about),
  f.duplicates.length ? `also found: ${f.duplicates.map(esc).join(', ')} (older, not used)` : '',
]);
const byId = new Map(found.map((f) => [f.type.id, f]));
const specs = specRows(results, found);
const specTable = table(
  'Specs and the reports that cover them',
  ['Suite', 'Spec', 'Tests', 'Passed', 'Failed', 'Skipped', 'Reports'],
  specs.map((s) => [
    esc(s.suite),
    esc(s.spec),
    s.tests,
    s.passed,
    s.failed,
    s.skipped,
    s.reports.map((id) => link(byId.get(id)!)).join(' · '),
  ]),
);
const latestRuns = [...new Map(runs.map((r) => [r.run.suite, r])).values()].map(summarize);
const runTable = table(
  'Latest recorded run of each suite',
  ['Suite', 'Started', 'Pass rate', 'Failed', 'Flaky'],
  latestRuns.map((s) => [
    esc(s.suite),
    esc(s.startedAt.slice(0, 16).replace('T', ' ')),
    `${s.passRate}%`,
    s.failed,
    s.flaky,
  ]),
);
write(
  'index.html',
  page(
    'Report hub',
    `<p>Every report of this run in one place. Missing means the run did not produce it; off means it was switched off with <code>AIQA_REPORTS_OFF</code>.</p>
${table('Reports', ['Report', 'Status', 'What it is for', 'Notes'], reportRows)}
<h2>Lineage</h2><p>From specs, to the runs that executed them, to the reports, to the artifacts the reports hold.</p>${lineageSvg(lineage(results, runs, found))}
${runTable}${specTable}`,
    0,
  ),
);
fs.writeFileSync(
  path.join(HUB, 'hub.json'),
  JSON.stringify(
    {
      reports: found.map((f) => ({
        id: f.type.id,
        status: f.status,
        source: f.source,
        duplicates: f.duplicates,
      })),
      specs,
      lineage: lineage(results, runs, found),
    },
    null,
    2,
  ),
);

const count = (s: string) => found.filter((f) => f.status === s).length;
console.log(
  `report:hub: reports/hub/index.html (${count('present')} reports, ${count('missing')} missing, ${count('off')} off, ${specs.length} specs; ${REPORT_TYPES.length} report types known)`,
);
