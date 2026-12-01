// pnpm report:allure: one Allure report for every suite that has run on this machine.
//   1. merge each suite's allure-results (UI, API, data, mobile, web app, contract) into
//      reports/allure/results, labelled by suite, with Loki and Tempo links for correlated tests
//   2. add the k6 thresholds and the latest agent-eval runs, converted from their own formats
//   3. allure generate with allurerc.mjs: categories, environment, history (reports/allure/history.jsonl)
//   4. tests that sent correlation ids get the order service's log lines for them (from .aiqa/logs)
// Options: --open (serve it when done), --grafana <url> (default AIQA_GRAFANA_URL or http://localhost:30300).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { HISTORY_DIR, mergeAllureResults, openRunHistory } from '@aiqa/reporting-engine';

const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const history = openRunHistory(HISTORY_DIR);
const runs = history.listRuns(500);
history.close();

const outDir = path.join(ROOT, 'reports', 'allure', 'results');
const LOGS = path.join(ROOT, '.aiqa', 'logs');
const summary = mergeAllureResults({
  root: ROOT,
  outDir,
  historyRuns: runs,
  k6Summary: path.join(ROOT, 'packages', 'load-tests', 'results', 'summary.json'),
  grafanaUrl: flag('--grafana') ?? process.env.AIQA_GRAFANA_URL,
  // CI saves `docker compose logs order-service` here; locally: pnpm stack:logs.
  serviceLogs: fs.existsSync(LOGS) ? fs.readdirSync(LOGS).map((f) => path.join(LOGS, f)) : [],
});

if (!summary.suites.length) {
  console.error('report:allure: no results found. Run a suite first, e.g. pnpm test:api.');
  process.exit(1);
}
for (const s of summary.suites)
  console.log(`  ${s.suite.padEnd(24)} ${String(s.results).padStart(4)} results  (${s.source})`);
console.log(
  `  ${summary.links} tests linked to Loki and Tempo, ${summary.logs} with the service's log lines attached`,
);

// Allure appends to the history file but does not create its folder.
fs.mkdirSync(
  path.dirname(path.resolve(ROOT, process.env.AIQA_ALLURE_HISTORY || 'reports/allure/history.jsonl')),
  { recursive: true },
);

// Node runs Allure's own entry point: no shell, so a checkout in a folder with spaces works on Windows.
const generate = spawnSync(
  process.execPath,
  [
    path.join(ROOT, 'node_modules', 'allure', 'cli.js'),
    'generate',
    outDir,
    '--clean',
    '--config',
    path.join(ROOT, 'allurerc.mjs'),
    ...(args.includes('--open') ? ['--open'] : []),
  ],
  {
    cwd: ROOT,
    stdio: 'inherit',
  },
);
if (generate.status !== 0) process.exit(generate.status ?? 1);
console.log('report:allure: reports/allure/report/index.html');
