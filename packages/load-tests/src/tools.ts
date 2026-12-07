/**
 * `pnpm perf:compare [k6|jmeter|gatling|locust]`: the same scenario (compare/README.md) in four
 * tools, each in its own Docker image on the stack's network, and one table of what each measured.
 * The stack must be up (`pnpm stack:up`). Results: packages/load-tests/results/compare/.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PKG = path.resolve(__dirname, '..');
const OUT = path.join(PKG, 'results', 'compare');
const NETWORK = 'aiqa-stack_default';
// The order service by its name on the compose network, which has no TLS; nothing leaves the machine.
const TARGET = 'http://order-service:8080'; // NOSONAR
export const IMAGES = {
  k6: 'grafana/k6:2.4.0',
  jmeter: 'justb4/jmeter:5.5',
  gatling: 'maven:3-eclipse-temurin-21',
  locust: 'locustio/locust:2.48.0',
};
type Tool = keyof typeof IMAGES;

export interface ToolResult {
  tool: Tool;
  orders: number;
  failedPct: number;
  postP95Ms: number;
  endToEndP95Ms?: number;
  seconds: number;
}

/** 95th percentile by nearest rank. */
export function p95(values: number[]): number {
  if (!values.length) return Number.NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(0.95 * s.length) - 1)]!;
}

/** One CSV line into fields; a field in double quotes may hold commas, and "" is a quote. */
export function csvFields(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted && c === '"' && line[i + 1] === '"') {
      field += '"';
      i++;
    } else if (c === '"') {
      quoted = !quoted;
    } else if (c === ',' && !quoted) {
      out.push(field);
      field = '';
    } else {
      field += c;
    }
  }
  out.push(field);
  return out;
}

/** JMeter's CSV results (.jtl): label, elapsed and success per sample. */
export function fromJtl(csv: string): Omit<ToolResult, 'tool' | 'seconds'> {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  const cols = csvFields(header!);
  const at = (name: string) => cols.indexOf(name);
  const samples = rows.map(csvFields).map((c) => ({
    label: c[at('label')]!,
    elapsed: Number(c[at('elapsed')]),
    ok: c[at('success')] === 'true',
  }));
  const posts = samples.filter((s) => s.label === 'POST /orders');
  const e2e = samples.filter((s) => s.label === 'order end to end');
  const http = samples.filter((s) => s.label !== 'order end to end');
  return {
    orders: posts.length,
    failedPct: http.length ? (http.filter((s) => !s.ok).length / http.length) * 100 : 0,
    postP95Ms: p95(posts.map((s) => s.elapsed)),
    endToEndP95Ms: p95(e2e.filter((s) => s.ok).map((s) => s.elapsed)),
  };
}

/** Locust's --csv <prefix>_stats.csv: one row per request name, percentiles as columns. */
export function fromLocust(csv: string): Omit<ToolResult, 'tool' | 'seconds'> {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  const cols = csvFields(header!);
  const rowOf = (name: string) => rows.map(csvFields).find((c) => c[cols.indexOf('Name')] === name);
  const post = rowOf('POST /orders');
  const e2e = rowOf('order end to end');
  const agg = rowOf('Aggregated');
  const num = (r: string[] | undefined, c: string) => Number(r?.[cols.indexOf(c)] ?? Number.NaN);
  return {
    orders: num(post, 'Request Count'),
    failedPct: (num(agg, 'Failure Count') / num(agg, 'Request Count')) * 100,
    postP95Ms: num(post, '95%'),
    endToEndP95Ms: num(e2e, '95%'),
  };
}

/**
 * Gatling's HTML report (index.html): its statistics table has a row per request, cells col-2 total,
 * col-4 failed (KO) and col-10 the 95th percentile.
 */
export function fromGatling(indexHtml: string): Omit<ToolResult, 'tool' | 'seconds'> {
  const rows = [...indexHtml.matchAll(/<tr id="req_[^"]*"[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => {
    const cell = (n: number) => Number(new RegExp(`col-${n}">([^<]*)<`).exec(row!)?.[1] ?? Number.NaN);
    return {
      name: /class="ellipsed-name">([^<]+)</.exec(row!)?.[1],
      total: cell(2),
      ko: cell(4),
      p95: cell(10),
    };
  });
  const post = rows.find((r) => r.name === 'POST /orders');
  const total = rows.reduce((n, r) => n + r.total, 0);
  return {
    orders: post?.total ?? 0,
    failedPct: total ? (rows.reduce((n, r) => n + r.ko, 0) / total) * 100 : 0,
    postP95Ms: post?.p95 ?? Number.NaN,
  };
}

function docker(args: string[]): number {
  const r = spawnSync('docker', ['run', '--rm', '--network', NETWORK, ...args], {
    stdio: 'inherit',
    cwd: ROOT,
  });
  return r.status ?? 1;
}

function runTool(tool: Tool): ToolResult {
  const started = Date.now();
  const out = path.join(OUT, tool);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const dir = (p: string) => path.join(PKG, p);
  let parsed: Omit<ToolResult, 'tool' | 'seconds'>;
  if (tool === 'k6') {
    docker([
      '--user',
      '0',
      '-v',
      `${dir('scripts')}:/scripts:ro`,
      '-v',
      `${dir('compare')}:/compare:ro`,
      '-v',
      `${out}:/out`,
      '-e',
      `ORDER_SERVICE_URL=${TARGET}`,
      '-e',
      'AUTH_TOKEN_URL=http://keycloak:8080/realms/aiqa/protocol/openid-connect/token',
      IMAGES.k6,
      'run',
      '--summary-export=/out/summary.json',
      '/compare/k6/order-flow.js',
    ]);
    const m = JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8')).metrics;
    parsed = {
      orders: m['http_reqs{name:POST /orders}']?.count ?? m.orders_accepted?.count ?? 0,
      failedPct: (m.http_req_failed?.value ?? 0) * 100,
      postP95Ms: m['http_req_duration{name:POST /orders}']?.['p(95)'],
      endToEndP95Ms: m.order_end_to_end?.['p(95)'],
    };
  } else if (tool === 'jmeter') {
    docker([
      '-v',
      `${dir('compare/jmeter')}:/plan:ro`,
      '-v',
      `${out}:/out`,
      IMAGES.jmeter,
      '-n',
      '-t',
      '/plan/order-flow.jmx',
      '-l',
      '/out/results.jtl',
      '-Jhost=order-service',
      '-Jjmeter.save.saveservice.output_format=csv',
    ]);
    parsed = fromJtl(fs.readFileSync(path.join(out, 'results.jtl'), 'utf8'));
  } else if (tool === 'gatling') {
    docker([
      '-v',
      `${dir('compare/gatling')}:/project`,
      '-v',
      `${out}:/results`,
      '-v',
      'aiqa-gatling-m2:/root/.m2',
      '-w',
      '/project',
      IMAGES.gatling,
      'mvn',
      '-q',
      '-B',
      'gatling:test',
      `-DbaseUrl=${TARGET}`,
    ]);
    const run = fs.readdirSync(out).find((d) => fs.existsSync(path.join(out, d, 'index.html')));
    parsed = fromGatling(run ? fs.readFileSync(path.join(out, run, 'index.html'), 'utf8') : '');
  } else {
    docker([
      '-v',
      `${dir('compare/locust')}:/mnt/locust:ro`,
      '-v',
      `${out}:/out`,
      // Locust's image runs as its own user (uid 1000), which cannot write to a folder of the CI
      // runner's user (uid 1001): run it as whoever owns the results. Docker Desktop maps any user.
      ...(process.getuid ? ['--user', `${process.getuid()}:${process.getgid?.() ?? 0}`] : []),
      IMAGES.locust,
      '-f',
      '/mnt/locust/locustfile.py',
      '--headless',
      '-u',
      '5',
      '-r',
      '5',
      '-t',
      '1m',
      '-H',
      TARGET,
      '--csv',
      '/out/locust',
    ]);
    parsed = fromLocust(fs.readFileSync(path.join(out, 'locust_stats.csv'), 'utf8'));
  }
  return { tool, ...parsed, seconds: Math.round((Date.now() - started) / 1000) };
}

export function table(results: ToolResult[]): string {
  const f = (n: number | undefined) => (n === undefined || Number.isNaN(n) ? 'n/a' : n.toFixed(0));
  return [
    '| Tool | Orders | Failed | POST /orders p95 (ms) | End to end p95 (ms) | Wall time (s) |',
    '| --- | --- | --- | --- | --- | --- |',
    ...results.map(
      (r) =>
        `| ${r.tool} | ${r.orders} | ${r.failedPct.toFixed(2)}% | ${f(r.postP95Ms)} | ${f(r.endToEndP95Ms)} | ${r.seconds} |`,
    ),
  ].join('\n');
}

if (require.main === module) {
  const only = process.argv[2] as Tool | undefined;
  if (only && !(only in IMAGES))
    throw new Error(`Unknown tool "${only}". Use one of: ${Object.keys(IMAGES).join(', ')}`);
  const results = (only ? [only] : (Object.keys(IMAGES) as Tool[])).map(runTool);
  const out = table(results);
  fs.writeFileSync(path.join(OUT, 'comparison.md'), `${out}\n`);
  console.log(`\n${out}`);
}
