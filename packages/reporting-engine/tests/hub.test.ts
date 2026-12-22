// Unit tests for the report hub that links every suite's report.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  findReports,
  hubEntryName,
  injectNav,
  lineage,
  lineageSvg,
  navBar,
  REPORT_TYPES,
  reportsOff,
  seedsOf,
  specRows,
  type AllureResult,
} from '../src';
import { run } from './helpers';

const temps: string[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) fs.rmSync(t, { recursive: true, force: true });
});
function repo(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'));
  temps.push(root);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}
const result = (
  suite: string,
  spec: string,
  status: AllureResult['status'],
  extra: Partial<AllureResult> = {},
): AllureResult => ({
  uuid: `${suite}-${spec}-${status}-${Math.random()}`,
  name: `${spec} test`,
  status,
  labels: [
    { name: 'parentSuite', value: suite },
    { name: 'suite', value: spec },
  ],
  ...extra,
});
const status = (found: ReturnType<typeof findReports>, id: string) => found.find((f) => f.type.id === id)!;
const none = { results: [], runs: [] };

describe('report hub', () => {
  it('finds reports on disk, a folder by its index.html or its first page, and marks the rest missing', () => {
    const root = repo({
      'reports/allure/report/index.html': '<html><body>allure</body></html>',
      'packages/playwright-framework/lighthouse-report/login.html': '<html><body>lh</body></html>',
    });
    const found = findReports(root, none, new Set());
    expect(status(found, 'allure')).toMatchObject({
      status: 'present',
      source: 'reports/allure/report',
      entry: 'index.html',
    });
    expect(status(found, 'lighthouse')).toMatchObject({ status: 'present', entry: 'login.html' });
    expect(hubEntryName(status(found, 'lighthouse'))).toBe('login.html');
    expect(status(found, 'mutation')).toMatchObject({ status: 'missing', note: 'not produced by this run' });
    expect(status(found, 'agent-evals')).toMatchObject({
      status: 'missing',
      note: 'no data for it in this run',
    });
    expect(status(found, 'environment').status).toBe('present');
    expect(found).toHaveLength(REPORT_TYPES.length);
  });

  it('uses the newest copy of a report found twice and lists the other as a duplicate', () => {
    const root = repo({
      'reports/allure/report/index.html': 'new',
      'packages/playwright-framework/allure-report/index.html': 'old',
    });
    const old = path.join(root, 'packages/playwright-framework/allure-report/index.html');
    fs.utimesSync(old, new Date('2026-01-01'), new Date('2026-01-01'));
    expect(status(findReports(root, none, new Set()), 'allure')).toMatchObject({
      source: 'reports/allure/report',
      duplicates: ['packages/playwright-framework/allure-report'],
    });
  });

  it('marks a report switched off as off, not missing, even when it is on disk', () => {
    const root = repo({ 'reports/mutation/mutation.html': 'm' });
    const off = reportsOff({ AIQA_REPORTS_OFF: 'mutation, coverage' });
    const found = findReports(root, none, off);
    expect(status(found, 'mutation')).toMatchObject({
      status: 'off',
      note: 'switched off (AIQA_REPORTS_OFF)',
    });
    expect(status(found, 'coverage').status).toBe('off');
    // A report that is off gets no link in the navigation bar.
    expect(navBar(found, 0)).not.toContain('Mutation');
  });

  it('builds accessibility, test-data and agent-eval pages only when their data exists', () => {
    const results = [
      result('UI', 'features/accessibility.spec.ts', 'passed'),
      result('Data and messaging', 'flows/order-flow.spec.ts', 'failed', {
        parameters: [{ name: 'seed', value: 'AIQA_SEED=424242' }],
      }),
    ];
    const found = findReports(
      repo({}),
      { results, runs: [run({ triage: ['passed'] }, 'agents')] },
      new Set(),
    );
    expect(['accessibility', 'test-data', 'agent-evals'].map((id) => status(found, id).status)).toEqual([
      'present',
      'present',
      'present',
    ]);
    expect(seedsOf(results)).toEqual([
      {
        test: 'flows/order-flow.spec.ts test',
        suite: 'Data and messaging',
        seed: '424242',
        status: 'failed',
      },
    ]);
  });

  it('links each spec to the reports that cover it, and counts its results', () => {
    const root = repo({
      'reports/allure/report/index.html': 'a',
      'packages/api-framework/playwright-report/index.html': 'p',
    });
    const results = [
      result('API', 'booking.spec.ts', 'passed'),
      result('API', 'booking.spec.ts', 'failed'),
      result('UI', 'cart.spec.ts', 'skipped'),
    ];
    const rows = specRows(results, findReports(root, { results, runs: [] }, new Set()));
    expect(rows).toEqual([
      {
        suite: 'API',
        spec: 'booking.spec.ts',
        tests: 2,
        passed: 1,
        failed: 1,
        skipped: 0,
        reports: ['allure', 'playwright-api'],
      },
      { suite: 'UI', spec: 'cart.spec.ts', tests: 1, passed: 0, failed: 0, skipped: 1, reports: ['allure'] },
    ]);
  });

  it('draws the lineage from specs to runs to reports to artifacts', () => {
    const root = repo({ 'reports/allure/report/index.html': 'a' });
    const results = [
      result('API', 'booking.spec.ts', 'failed', {
        attachments: [
          { name: 'trace', source: 't.zip' },
          { name: 'order-service log lines for aiqa-1', source: 'l.txt' },
        ],
      }),
    ];
    const l = lineage(
      results,
      [run({ a: ['passed'] }, 'api')],
      findReports(root, { results, runs: [] }, new Set()),
    );
    expect(l.edges).toEqual(
      expect.arrayContaining([
        ['spec:API', 'run:API'],
        ['run:API', 'report:allure'],
        ['report:allure', 'artifact:traces'],
        ['report:allure', 'artifact:service logs'],
      ]),
    );
    expect(l.nodes.find((n) => n.id === 'run:API')?.label).toBe('API run 100% green');
    expect(lineageSvg(l)).toContain('<title id="lineage-title">');
  });

  it('puts the same navigation bar on every page, once, escaping titles', () => {
    const found = findReports(repo({ 'reports/allure/report/index.html': 'a' }), none, new Set());
    const nav = navBar(found, 2, 'allure');
    expect(nav).toContain('href="../../index.html"');
    expect(nav).toContain('href="../../r/allure/index.html" aria-current="page"');
    const once = injectNav('<html><body class="x"><p>report</p></body></html>', nav);
    expect(injectNav(once, nav).match(/id="aiqa-hub-nav"/g)).toHaveLength(1);
    expect(once.indexOf('aiqa-hub-nav')).toBeGreaterThan(once.indexOf('<body class="x">'));
    expect(injectNav('<p>no body</p>', nav).startsWith('<nav')).toBe(true);
  });
});
