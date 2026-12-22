// pnpm perf:load: runs one k6 load profile against the order service stack and records the result.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  createRunRepository,
  DASHBOARD_DIR,
  HISTORY_DIR,
  pipelineName,
  pushRunMetrics,
  renderDashboard,
  type ResultRecord,
  type StoredRun,
} from '@aiqa/reporting-engine';
import { capacityNote } from './capacity';
import { cleanCpuProfile, flameGraphSvg } from './flame';
import { compareRun, formatComparison } from './compare';
import { keyMetrics, type K6Summary } from './metrics';
import { pickProfile, PROFILES, profileNamed, profileTable, type Profile } from './profiles';

export { keyMetrics } from './metrics';

/**
 * `pnpm perf:load <profile>`: runs one load profile (src/profiles.ts) against the order-service stack
 * in k6's Docker image, does what the profile needs around it (stops a dependency, seeds a million
 * orders, counts lost orders, samples memory), records the numbers in the run history (suite "load",
 * one trend per profile), and compares them with the profile's earlier runs. Exits with k6's own
 * code: 0 when every threshold held, 99 when one was crossed (or an order was lost).
 *
 *   pnpm perf:load --list          the profiles
 *   pnpm perf:load random          one of them, picked at random (not breakpoint, soak or browser)
 *   pnpm perf:capacity             a capacity note from the breakpoint and soak runs
 *
 * The stack must be up first (`pnpm stack:up`).
 */
const ROOT = path.resolve(__dirname, '..', '..', '..');
const COMPOSE = path.join(ROOT, 'infrastructure', 'docker', 'stack.compose.yml');
const RESULTS = path.resolve(__dirname, '..', 'results');
const SUMMARY = path.join(RESULTS, 'summary.json');
const testIdOf = (profile: string) => `k6-order-flow-${profile}`;

/**
 * Records one k6 run in the run history (suite "load", one test per profile so each profile has its
 * own trend), regenerates the dashboard, compares the run with the profile's earlier ones and, when
 * AIQA_PUSHGATEWAY is set, pushes the run's metrics for Grafana. `extra` adds the runner's own
 * measures (lost orders, soak drift). Returns the comparison text.
 */
export async function record(
  profile: string,
  exitCode: number,
  startedAt: Date,
  summaryFile = SUMMARY,
  extra: Record<string, number> = {},
  failure?: string,
): Promise<string> {
  const summary = fs.existsSync(summaryFile)
    ? (JSON.parse(fs.readFileSync(summaryFile, 'utf8')) as K6Summary)
    : undefined;
  const runId = randomUUID();
  const passed = exitCode === 0 && !failure;
  const metrics =
    summary || Object.keys(extra).length ? { ...(summary ? keyMetrics(summary) : {}), ...extra } : undefined;
  const result: ResultRecord = {
    runId,
    testId: testIdOf(profile),
    retry: 0,
    title: `order service under the ${profile} profile`,
    file: `packages/load-tests/scripts/${profileNamed(profile)?.script ?? 'order-flow.js'}`,
    project: 'k6',
    status: passed ? 'passed' : 'failed',
    durationMs: Date.now() - startedAt.getTime(),
    errorMessage: passed
      ? undefined
      : (failure ??
        (exitCode === 99
          ? 'k6: a threshold was crossed (see the k6 output for which)'
          : `k6 exited with code ${exitCode}`)),
    failureCategory: passed ? undefined : exitCode === 99 || failure ? 'performance' : 'infrastructure',
    metrics,
  };
  const run: StoredRun = {
    run: {
      id: runId,
      suite: 'load',
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      environment: process.env.CI ? 'ci' : 'local',
      gitSha: process.env.GITHUB_SHA,
      branch: process.env.GITHUB_REF_NAME,
      pipeline: pipelineName(),
    },
    results: [result],
  };
  const repo = createRunRepository(HISTORY_DIR);
  let history: StoredRun[];
  let comparison = '';
  try {
    const earlier = repo
      .listRuns(500)
      .flatMap((r) => r.results)
      .filter((r) => r.testId === result.testId && r.status === 'passed' && r.metrics)
      .map((r) => r.metrics!);
    if (metrics) comparison = formatComparison(profile, compareRun(metrics, earlier));
    repo.saveRun(run);
    history = repo.listRuns(50);
    fs.mkdirSync(DASHBOARD_DIR, { recursive: true });
    fs.writeFileSync(path.join(DASHBOARD_DIR, 'index.html'), renderDashboard(history));
  } finally {
    repo.close();
  }
  if (metrics) console.log(`Recorded in the run history: ${JSON.stringify(metrics)}`);
  if (comparison) console.log(comparison);
  if (process.env.AIQA_PUSHGATEWAY) await pushRunMetrics(process.env.AIQA_PUSHGATEWAY, run, history);
  return comparison;
}

// ---- around a run -------------------------------------------------------------------------------

const compose = (args: string[], options: { quiet?: boolean } = {}) =>
  spawnSync('docker', ['compose', '-f', COMPOSE, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: options.quiet ? 'pipe' : ['ignore', 'pipe', 'inherit'],
  });

/** One SQL statement in the stack's Postgres; its single value, trimmed. */
export function psql(sql: string): string {
  const r = compose(['exec', '-T', 'postgres', 'psql', '-U', 'aiqa', '-d', 'shop', '-tAc', sql], {
    quiet: true,
  });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
}

/** The id the k6 volume scripts compute for seeded order or customer n (order-flow.js seededId). */
export const SEEDED_ID_SQL = (kind: string, n: string) =>
  `overlay(overlay(md5('vol-${kind}-' || ${n}) placing '4' from 13) placing '8' from 17)::uuid`;

/** A million orders (one line each) across 10,000 customers, once: skipped when already there. */
export function seedVolume(orders = 1_000_000): void {
  const last = psql(`SELECT count(*) FROM orders WHERE id = ${SEEDED_ID_SQL('order', String(orders))}`);
  if (last === '1')
    return console.log(`volume: ${orders.toLocaleString('en-US')} seeded orders already there`);
  console.log(`volume: seeding ${orders.toLocaleString('en-US')} orders (a minute or two)...`);
  const started = Date.now();
  psql(
    `INSERT INTO products (sku, name, price_cents, stock) VALUES ('VOL-1', 'Volume product', 1000, 0) ON CONFLICT DO NOTHING`,
  );
  psql(
    `INSERT INTO orders (id, customer_id, status, total_cents, currency, created_at)
     SELECT ${SEEDED_ID_SQL('order', 'i')}, ${SEEDED_ID_SQL('customer', '(i % 10000)')}, 'confirmed', 1000, 'USD',
            now() - (i || ' seconds')::interval
     FROM generate_series(1, ${orders}) AS i ON CONFLICT DO NOTHING`,
  );
  psql(
    `INSERT INTO order_lines (order_id, line_no, sku, quantity, unit_price_cents)
     SELECT ${SEEDED_ID_SQL('order', 'i')}, 1, 'VOL-1', 1, 1000 FROM generate_series(1, ${orders}) AS i ON CONFLICT DO NOTHING`,
  );
  psql('ANALYZE orders; ANALYZE order_lines');
  console.log(`volume: seeded in ${Math.round((Date.now() - started) / 1000)} s`);
}

/**
 * Accepted orders that never reached the database. Waits (up to 5 minutes) until the count of orders
 * written since the run began stops growing or reaches what k6 saw accepted.
 */
export async function lostOrders(
  accepted: number,
  since: string,
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
) {
  let stored = 0;
  let unchanged = 0;
  for (let waited = 0; waited < 300; waited += 5) {
    const now = Number(psql(`SELECT count(*) FROM orders WHERE created_at >= '${since}'::timestamptz`));
    unchanged = now === stored ? unchanged + 1 : 0;
    stored = now;
    if (stored >= accepted || unchanged >= 6) break;
    await sleep(5000);
  }
  return Math.max(0, accepted - stored);
}

/** The order service's resident memory, from Prometheus (host port 9090). */
async function serviceRss(): Promise<number | undefined> {
  try {
    const url = `${process.env.AIQA_PROMETHEUS_URL ?? 'http://localhost:9090'}/api/v1/query?query=${encodeURIComponent('process_memory_bytes{kind="rss"}')}`;
    const body = (await (await fetch(url)).json()) as { data?: { result?: { value: [number, string] }[] } };
    const v = body.data?.result?.[0]?.value?.[1];
    return v ? Number(v) : undefined;
  } catch {
    return undefined;
  }
}

/** Runs the profile's k6 script; chaos steps run beside it on their own clock. */
function runK6(profile: Profile, env: Record<string, string>): Promise<number> {
  const out = `/results/${profile.name}`;
  const args = [
    'compose',
    '-f',
    COMPOSE,
    '--profile',
    'perf',
    'run',
    '--rm',
    '-e',
    `PROFILE=${profile.name}`,
    '-e',
    'K6_WEB_DASHBOARD=true',
    '-e',
    'K6_WEB_DASHBOARD_PORT=-1',
    '-e',
    `K6_WEB_DASHBOARD_EXPORT=${out}/dashboard.html`,
    ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    profile.service ?? 'k6',
    'run',
    `--summary-export=${out}/summary.json`,
    '-o',
    'opentelemetry',
    `/scripts/${profile.script}`,
  ];
  const timers = (profile.chaos ?? []).flatMap((c) => [
    setTimeout(() => {
      console.log(`chaos: stopping ${c.service} for ${c.forS} s`);
      compose(['stop', c.service], { quiet: true });
    }, c.atS * 1000),
    setTimeout(
      () => {
        console.log(`chaos: starting ${c.service} again`);
        compose(['start', c.service], { quiet: true });
      },
      (c.atS + c.forS) * 1000,
    ),
  ]);
  return new Promise((resolve, reject) => {
    const k6 = spawn('docker', args, { stdio: 'inherit', cwd: ROOT });
    k6.on('error', (e) => reject(new Error(`Could not start docker: ${e.message}. Is Docker running?`)));
    k6.on('exit', (code) => {
      timers.forEach(clearTimeout);
      // Whatever happened, leave no dependency stopped.
      for (const c of profile.chaos ?? []) compose(['start', c.service], { quiet: true });
      resolve(code ?? 1);
    });
  });
}

/**
 * Containers running beside the stack (not `aiqa-stack-*`). They share Docker's VM with the service
 * under test: on 30 Nov the idle kind cluster (aiqa-control-plane) took 1.5 to 3.5 CPUs and the stress
 * run handled 53 orders a second instead of 132. Named in a warning, so a slow run explains itself.
 */
export function otherContainers(dockerPsNames: string): string[] {
  return dockerPsNames
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter((name) => name && !name.startsWith('aiqa-stack-'));
}

function warnAboutOtherContainers(): void {
  const ps = spawnSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' });
  if (ps.status !== 0) return;
  const others = otherContainers(ps.stdout);
  if (others.length === 0) return;
  const message = `Other containers share Docker with the stack and can slow the service under test: ${others.join(', ')}`;
  // Azure DevOps shows the logging command as a warning on the run; elsewhere it is a plain line.
  console.warn(process.env.TF_BUILD ? `##vso[task.logissue type=warning]${message}` : `warning: ${message}`);
}

/** V8 sizes its heap to the load in about the first 40 minutes of a soak (7 Dec): not a leak. */
const SOAK_WARM_UP_MINUTES = 40;

/**
 * Where a soak's memory window starts: half-way, but not before the warm-up ends. Judged only when
 * at least 10 minutes are left after that start, so a short soak cannot fail on warm-up growth.
 */
export function soakWindowStart(soakMinutes: number): { minutes: number; judged: boolean } {
  const minutes = Math.max(soakMinutes / 2, SOAK_WARM_UP_MINUTES);
  return minutes + 10 <= soakMinutes
    ? { minutes, judged: true }
    : { minutes: Math.max(soakMinutes / 2, 1), judged: false };
}

async function main(): Promise<void> {
  const arg = process.argv[2];
  // Record only, for a k6 run that happened elsewhere (a Kubernetes Job):
  //   run.ts --record <profile> <exit code> <summary.json> <started-at ISO>
  if (arg === '--record') {
    const [profile = 'smoke', code = '1', file = SUMMARY, started] = process.argv.slice(3);
    const extra: Record<string, number> = {};
    const s = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as K6Summary) : undefined;
    const first = s?.metrics['order_end_to_end{window:first}']?.['p(95)'];
    const last = s?.metrics['order_end_to_end{window:last}']?.['p(95)'];
    if (first && last) extra.p95_drift_pct = Math.round(((last - first) / first) * 1000) / 10;
    const drifted =
      (extra.p95_drift_pct ?? 0) >= 20 ? `p95 drifted ${extra.p95_drift_pct}% (limit 20%)` : undefined;
    await record(profile, Number(code), started ? new Date(started) : new Date(), file, extra, drifted);
    process.exitCode = Number(code) || (drifted ? 99 : 0);
    return;
  }
  if (arg === '--list') return void console.log(profileTable());
  if (arg === 'capacity') return writeCapacity();

  const asked = arg ?? process.env.K6_PROFILE ?? 'smoke';
  const name = asked === 'random' ? pickProfile().name : asked;
  if (asked === 'random') console.log(`Picked at random: the ${name} profile.`);
  const profile = profileNamed(name);
  if (!profile)
    throw new Error(`Unknown profile "${name}". Use one of: ${PROFILES.map((p) => p.name).join(', ')}`);
  if (profile.clusterOnly) throw new Error(`"${name}" runs in the cluster: pnpm k8s:test load ${name}`);
  const dir = path.join(RESULTS, profile.name);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['summary.json', 'dashboard.html']) fs.rmSync(path.join(dir, f), { force: true });
  warnAboutOtherContainers();
  if (profile.seed === 'volume') seedVolume(Number(process.env.VOLUME_ORDERS ?? 1_000_000));

  const since = profile.lostCheck ? psql('SELECT now()') : '';
  const env: Record<string, string> = {};
  if (process.env.SOAK_MINUTES) env.SOAK_MINUTES = process.env.SOAK_MINUTES;
  if (process.env.VOLUME_ORDERS) env.VOLUME_ORDERS = process.env.VOLUME_ORDERS;
  const startedAt = new Date();
  // Memory is compared over the second half of a soak: the first half is V8 sizing its heap to the
  // load (on the 7 Dec soak RSS rose 236 to 290 MB in 40 minutes, then held at 290-291 MB), which is
  // not a leak. A leak keeps climbing, so it shows in the second half too. The window starts no
  // earlier than that warm-up; a soak too short to leave 10 minutes after it (SOAK_MINUTES under 50)
  // reports memory but does not judge it: on 7 Dec a 30-minute soak "grew" 13% while still warming.
  let rssStart: number | undefined;
  const soakMinutes = Number(process.env.SOAK_MINUTES) || profile.minutes;
  const memoryFrom = soakWindowStart(soakMinutes);
  const rssTimer = profile.soak
    ? setTimeout(async () => (rssStart = await serviceRss()), memoryFrom.minutes * 60_000)
    : undefined;
  // --flame: 30 s of the service's CPU, from a minute in (or half-way through a short run).
  const flame = process.argv.includes('--flame')
    ? new Promise<void>((resolve) =>
        setTimeout(
          async () => {
            try {
              const url = `${process.env.ORDER_SERVICE_URL ?? 'http://localhost:8088'}/debug/cpu-profile?seconds=30`;
              const cpu = cleanCpuProfile(await (await fetch(url, { method: 'POST' })).json());
              fs.writeFileSync(path.join(dir, 'service.cpuprofile'), JSON.stringify(cpu));
              fs.writeFileSync(
                path.join(dir, 'flame.svg'),
                flameGraphSvg(cpu, `order service under ${profile.name}`),
              );
              console.log(`flame graph: ${path.relative(ROOT, path.join(dir, 'flame.svg'))}`);
            } catch (e) {
              console.warn(`flame graph not taken: ${(e as Error).message}`);
            }
            resolve();
          },
          Math.min(60, profile.minutes * 30) * 1000,
        ),
      )
    : Promise.resolve();
  const exitCode = await runK6(profile, env);
  clearTimeout(rssTimer);
  await flame;

  const summaryFile = path.join(dir, 'summary.json');
  const summary = fs.existsSync(summaryFile)
    ? (JSON.parse(fs.readFileSync(summaryFile, 'utf8')) as K6Summary)
    : undefined;
  const extra: Record<string, number> = {};
  const failures: string[] = [];
  if (profile.lostCheck && summary) {
    const accepted = summary.metrics.orders_accepted?.count ?? 0;
    extra.lost_orders = await lostOrders(accepted, since);
    console.log(`lost orders: ${extra.lost_orders} of ${accepted} accepted`);
    if (extra.lost_orders > 0)
      failures.push(`${extra.lost_orders} accepted order(s) never reached the database`);
  }
  if (profile.soak && summary) {
    const first = summary.metrics['order_end_to_end{window:first}']?.['p(95)'];
    const last = summary.metrics['order_end_to_end{window:last}']?.['p(95)'];
    if (first && last) extra.p95_drift_pct = Math.round(((last - first) / first) * 1000) / 10;
    const rssEnd = await serviceRss();
    if (rssStart && rssEnd)
      extra.memory_growth_pct = Math.round(((rssEnd - rssStart) / rssStart) * 1000) / 10;
    console.log(
      `soak: p95 drift ${extra.p95_drift_pct ?? '?'}%, memory growth from minute ${memoryFrom.minutes} ${extra.memory_growth_pct ?? '?'}%` +
        (memoryFrom.judged
          ? ''
          : ` (not judged: ${soakMinutes} minutes is too short to get past the warm-up)`),
    );
    if ((extra.p95_drift_pct ?? 0) >= 20) failures.push(`p95 drifted ${extra.p95_drift_pct}% (limit 20%)`);
    if (memoryFrom.judged && (extra.memory_growth_pct ?? 0) >= 10)
      failures.push(`memory grew ${extra.memory_growth_pct}% from minute ${memoryFrom.minutes} (limit 10%)`);
  }
  // The latest run of any profile is what the report hub and Allure show.
  for (const f of ['summary.json', 'dashboard.html'])
    if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(RESULTS, f));
  // Breakpoint stops itself (k6 exit 99) once orders fail: that is its result, not a failure, as long
  // as it recorded the rate it reached.
  const reached = profile.name === 'breakpoint' && exitCode === 99 && summary?.metrics.breakpoint_rate?.max;
  if (reached) console.log(`breakpoint: orders stayed within objective up to ${reached.toFixed(1)} orders/s`);
  const code = reached ? 0 : exitCode;
  const comparison = await record(
    profile.name,
    code,
    startedAt,
    summaryFile,
    extra,
    failures.join('; ') || undefined,
  );
  if (comparison) fs.writeFileSync(path.join(dir, 'comparison.txt'), `${comparison}\n`);
  process.exitCode = code || (failures.length ? 99 : 0);
}

/**
 * The breakpoint and soak (or load) numbers from k6 summaries in a results folder
 * (<dir>/breakpoint/summary.json, <dir>/soak/summary.json): for a pipeline that ran the two
 * profiles on different machines and brought their results together.
 */
export function capacityFromResults(dir: string): {
  breakpointRate?: number;
  normalP95Ms?: number;
  normal?: string;
} {
  const read = (profile: string) => {
    const file = path.join(dir, profile, 'summary.json');
    return fs.existsSync(file)
      ? keyMetrics(JSON.parse(fs.readFileSync(file, 'utf8')) as K6Summary)
      : undefined;
  };
  const bp = read('breakpoint');
  const normal = read('soak') ? 'soak' : read('load') ? 'load' : undefined;
  return {
    breakpointRate: bp?.breakpoint_rate,
    normalP95Ms: normal ? read(normal)?.end_to_end_p95_ms : undefined,
    normal,
  };
}

/** pnpm perf:capacity: the note from the latest breakpoint and soak (or load) runs. */
function writeCapacity(): void {
  const flag = (n: string, d: number) => {
    const i = process.argv.indexOf(n);
    return i > 0 ? Number(process.argv[i + 1]) : d;
  };
  // --results <dir>: from summaries in that folder instead of this machine's run history.
  const from = process.argv.indexOf('--results');
  if (from > 0) {
    const dir = path.resolve(process.argv[from + 1] ?? RESULTS);
    const { breakpointRate, normalP95Ms, normal } = capacityFromResults(dir);
    if (!breakpointRate || !normalP95Ms)
      throw new Error(`Needs breakpoint/summary.json and soak/ (or load/) summary.json under ${dir}.`);
    const note = capacityNote({
      breakpointRate,
      normalP95Ms,
      thinkS: flag('--think', 30),
      headroom: flag('--headroom', 0.7),
      source: `breakpoint and ${normal} runs in ${path.relative(ROOT, dir) || dir}`,
      at: new Date().toISOString().slice(0, 10),
    });
    fs.mkdirSync(RESULTS, { recursive: true });
    fs.writeFileSync(path.join(RESULTS, 'capacity.md'), note);
    console.log(note);
    return;
  }
  const repo = createRunRepository(HISTORY_DIR);
  try {
    // Newest first, whatever order the history store lists runs in.
    const all = repo
      .listRuns(500)
      .flatMap((r) => r.results.map((x) => ({ ...x, at: r.run.startedAt })))
      .sort((a, b) => b.at.localeCompare(a.at));
    const latest = (profile: string) => all.find((r) => r.testId === testIdOf(profile) && r.metrics);
    const bp = latest('breakpoint');
    const normal = latest('soak') ?? latest('load');
    if (!bp?.metrics?.breakpoint_rate || !normal?.metrics?.end_to_end_p95_ms)
      throw new Error(
        'Needs a recorded breakpoint run and a soak or load run: pnpm perf:load breakpoint, then soak.',
      );
    const note = capacityNote({
      breakpointRate: bp.metrics.breakpoint_rate,
      normalP95Ms: normal.metrics.end_to_end_p95_ms,
      thinkS: flag('--think', 30),
      headroom: flag('--headroom', 0.7),
      source: `breakpoint run of ${bp.at.slice(0, 10)} and ${normal.testId.replace('k6-order-flow-', '')} run of ${normal.at.slice(0, 10)}`,
      at: new Date().toISOString().slice(0, 10),
    });
    fs.mkdirSync(RESULTS, { recursive: true });
    fs.writeFileSync(path.join(RESULTS, 'capacity.md'), note);
    console.log(note);
  } finally {
    repo.close();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error((error as Error).message);
    process.exitCode = 1;
  });
}
