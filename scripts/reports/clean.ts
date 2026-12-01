// pnpm report:clean: removes the results the previous run left behind (every suite's allure-results,
// the merged results, the saved service logs), so the next report holds only the next run.
// The Allure history file and the run history are kept: they are what make trends.
import fs from 'node:fs';
import path from 'node:path';
import { ALLURE_SOURCES } from '@aiqa/reporting-engine';

const ROOT = path.resolve(__dirname, '..', '..');
const targets = [
  ...ALLURE_SOURCES.map((s) => s.dir),
  'reports/allure/results',
  'reports/allure/report',
  'reports/hub',
  '.aiqa/logs',
  // k6's summary of the last load run: without a load test in this run it would be reported as this run's
  'packages/load-tests/results/summary.json',
];
for (const t of targets) fs.rmSync(path.join(ROOT, t), { recursive: true, force: true });
console.log(`report:clean: removed ${targets.length} result folders (history kept).`);
