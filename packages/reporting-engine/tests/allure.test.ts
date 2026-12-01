import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ALLURE_SOURCES,
  historyRunToAllure,
  k6ToAllure,
  linesFor,
  mergeAllureResults,
  observabilityLinks,
  type AllureResult,
} from '../src';
import { run } from './helpers';

const temps: string[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) fs.rmSync(t, { recursive: true, force: true });
});
const tempRoot = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allure-merge-'));
  temps.push(dir);
  return dir;
};
const write = (file: string, body: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
};
const results = (dir: string) =>
  fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('-result.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as AllureResult);
const label = (r: AllureResult, name: string) => r.labels?.find((l) => l.name === name)?.value;

describe('merged Allure report of every suite', () => {
  it('labels each suite, links a correlated test to Loki and Tempo, and attaches its service log lines', () => {
    const root = tempRoot();
    const api = path.join(root, ALLURE_SOURCES[1].dir);
    const data = path.join(root, ALLURE_SOURCES[2].dir);
    write(path.join(api, 'a-result.json'), {
      uuid: 'a',
      name: 'GET /ping',
      status: 'passed',
      labels: [{ name: 'parentSuite', value: 'chromium' }],
    });
    write(path.join(data, 'b-result.json'), {
      uuid: 'b',
      name: 'an order with an unknown SKU is rejected',
      status: 'failed',
      steps: [{ attachments: [{ name: 'correlation.json', source: 'c-attachment.json' }] }],
    });
    write(path.join(data, 'c-attachment.json'), {
      requestId: 'aiqa-1234abcd',
      traceId: 'f'.repeat(32),
      calls: 2,
    });
    const log = path.join(root, 'order-service.log');
    write(
      log,
      [
        '{"message":"http request","requestId":"aiqa-1234abcd","status":202}',
        '{"message":"http request","requestId":"other"}',
        '{"message":"order rejected","requestId":"aiqa-1234abcd"}',
      ].join('\n'),
    );
    const out = path.join(root, 'merged');
    const summary = mergeAllureResults({
      root,
      outDir: out,
      serviceLogs: [log],
      grafanaUrl: 'http://grafana.test',
    });

    expect(summary.suites.map((s) => [s.suite, s.results])).toEqual([
      ['API', 1],
      ['Data and messaging', 1],
    ]);
    expect(summary).toMatchObject({ links: 1, logs: 1 });
    const merged = results(out);
    expect(merged.map((r) => label(r, 'parentSuite')).sort()).toEqual(['API', 'Data and messaging']);
    const failed = merged.find((r) => r.uuid === 'b')!;
    expect(failed.links?.map((l) => l.name)).toEqual([
      'Logs for aiqa-1234abcd (Loki)',
      expect.stringMatching(/^Trace ffffffff… \(Tempo\)$/),
    ]);
    const attached = failed.attachments!.find((a) => a.name.startsWith('order-service log lines'))!;
    expect(fs.readFileSync(path.join(out, attached.source), 'utf8').trim().split('\n')).toHaveLength(2);
    expect(fs.existsSync(path.join(out, 'c-attachment.json'))).toBe(true);
  });

  it('leaves out suites that did not run, and empties the merged folder first', () => {
    const root = tempRoot();
    const out = path.join(root, 'merged');
    write(path.join(out, 'stale-result.json'), { uuid: 'stale', name: 'old', status: 'passed' });
    expect(mergeAllureResults({ root, outDir: out }).suites).toEqual([]);
    expect(fs.readdirSync(out)).toEqual([]);
  });

  it('turns each k6 threshold into a result that fails when it was crossed', () => {
    const summary = {
      metrics: {
        http_req_failed: { thresholds: { 'rate<0.01': false } },
        order_end_to_end: { thresholds: { 'p(95)<300': true } },
        iterations: { count: 60 },
      },
    };
    const converted = k6ToAllure(summary, 0, 'smoke');
    expect(converted.map((r) => [r.name, r.status])).toEqual([
      ['http_req_failed rate<0.01', 'passed'],
      ['order_end_to_end p(95)<300', 'failed'],
    ]);
    expect(label(converted[0]!, 'parentSuite')).toBe('Load (k6)');
    // The same threshold keeps its history id from run to run, so Allure can draw its history.
    expect(k6ToAllure(summary, 1)[0]!.historyId).toBe(converted[0]!.historyId);
  });

  it('turns an agent-eval run into one result per case, its last attempt, metrics as parameters', () => {
    const stored = run({ triage: ['failed', 'passed'], planner: ['failed'] }, 'agents');
    stored.results[0]!.metrics = { accuracy_pct: 93.3 };
    const converted = historyRunToAllure(stored, 'Agent evals');
    expect(converted.map((r) => [r.name, r.status]).sort()).toEqual([
      ['test planner', 'failed'],
      ['test triage', 'passed'],
    ]);
    expect(converted.find((r) => r.name === 'test triage')!.statusDetails?.flaky).toBe(true);
  });

  it('uses the latest run of each history suite, and k6 thresholds over the k6 history', () => {
    const root = tempRoot();
    const k6 = path.join(root, 'summary.json');
    write(k6, { metrics: { checks: { thresholds: { 'rate>0.99': false } } } });
    const older = run({ triage: ['failed'] }, 'agents');
    const newer = run({ triage: ['passed'] }, 'agents');
    const summary = mergeAllureResults({
      root,
      outDir: path.join(root, 'm'),
      k6Summary: k6,
      historyRuns: [older, newer, run({ x: ['passed'] }, 'load')],
    });
    expect(summary.suites.map((s) => [s.suite, s.results])).toEqual([
      ['Load (k6)', 1],
      ['Agent evals', 1],
    ]);
    expect(results(path.join(root, 'm')).some((r) => r.name === 'test triage' && r.status === 'passed')).toBe(
      true,
    );
  });

  it('builds Grafana Explore links and finds only the lines with the request id', () => {
    const [logs, trace] = observabilityLinks(
      { requestId: 'aiqa-1', traceId: 'a'.repeat(32) },
      'http://g.test/',
    );
    const pane = (url: string) => JSON.parse(new URL(url).searchParams.get('panes')!).a;
    expect(pane(logs!.url).queries[0].expr).toBe('{app="order-service"} |= "aiqa-1"');
    expect(pane(trace!.url).queries[0]).toMatchObject({
      datasource: { uid: 'tempo' },
      query: 'a'.repeat(32),
    });
    expect(logs!.url.startsWith('http://g.test/explore?')).toBe(true);
    expect(linesFor('aiqa-1', ['x aiqa-1 y', 'nothing'])).toEqual(['x aiqa-1 y']);
  });
});
