#!/usr/bin/env node
// Scalability of the order service in the Kubernetes stack: the same burst of orders against one
// replica, then three, then three that drop to one while the burst is still arriving. It checks what
// scaling out must never break and what it should bring:
//
//   - every order is confirmed exactly once at every size (each phase has a product with exactly as
//     much stock as orders, so a lost order stays pending and a double reservation leaves a later
//     order rejected for want of stock);
//   - with three replicas, Kafka's consumer group spreads the work: every replica handles a share;
//   - scaling in under load loses nothing: the partitions of the replicas that stop move to the one
//     that stays, and their uncommitted messages are handled there;
//   - three replicas do not collapse the throughput. On the one-node kind cluster they share one
//     machine (four vCPUs on GitHub's runners) with Postgres, Kafka, Keycloak and Prometheus, so they
//     mostly compete for the same CPUs: across seven runs three replicas ran at 0.65x to 0.88x one
//     replica's rate, lower after the other suites had run. The gate is therefore a floor that catches
//     a real fault (a rebalance loop, a lock storm, a replica doing nothing), ratio >= 0.5, not a
//     speed-up; the ratio is recorded in the report so a multi-node cluster can raise the bar. Each phase is warmed up first
//     (DEFAULTS.warmupOrders), so the ratio compares replicas at work, not replicas starting up.
//
//   pnpm k8s:scale                    against the kind cluster (pnpm k8s:up first)
//   node scripts/k8s-scale.mjs --orders 1200 --concurrency 24 --min-ratio 0.5
//
// The report goes to .aiqa/k8s/scale-<time>.json (the Kubernetes workflow uploads that folder).
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULTS = {
  service: 'http://localhost:30088',
  tokenUrl: 'http://localhost:30180/realms/aiqa/protocol/openid-connect/token',
  context: 'kind-aiqa',
  namespace: 'aiqa',
  orders: 1200,
  concurrency: 24,
  minRatio: 0.5,
  /** Each replica's least share of the orders when there are three: a third would be perfect. */
  minShare: 0.15,
  /**
   * Orders sent, untimed, before each timed burst. A replica that has just started pays its first
   * Kafka send (about a second, measured) and its first database connections; without a warm-up the
   * three-replica phase timed two cold replicas against one warm one, and the ratio swung between
   * 0.65 and 0.84 on GitHub's runners. The gate compares replicas at work, not starting up.
   */
  warmupOrders: 120,
  /**
   * Products a burst is spread over. With one product every reservation locks the same stock row,
   * so three replicas queued on that one lock and ran at 0.65x to 0.79x of one replica: that measured
   * a hot row, not scaling. Real traffic spreads over products. Each still gets exactly as much
   * stock as it has orders, so a lost or doubled order still shows.
   */
  products: 12,
  phaseTimeoutMs: 300_000,
};

/** One order of one unit of `sku` at 1 dollar, as the service accepts it on POST /orders. */
export const newOrder = (sku) => ({
  id: randomUUID(),
  customerId: randomUUID(),
  currency: 'USD',
  totalCents: 100,
  lines: [{ sku, quantity: 1, unitPriceCents: 100 }],
});

/**
 * The members of the order-service consumer group and how many partitions each holds, from
 * `kafka-consumer-groups.sh --describe --members`. A group that is rebalancing or empty has none.
 */
export function consumerMembers(text, group = 'order-service') {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter((cols) => cols[0] === group && cols.length >= 5 && /^\d+$/.test(cols.at(-1)))
    .map((cols) => ({ consumer: cols[1], partitions: Number(cols.at(-1)) }));
}

/** True when the group has exactly `replicas` members and every partition is held by one of them. */
export const groupSettled = (members, replicas, partitions = 3) =>
  members.length === replicas &&
  members.every((m) => m.partitions > 0) &&
  members.reduce((sum, m) => sum + m.partitions, 0) === partitions;

/** orders_processed_total{outcome="confirmed"} from one replica's Prometheus text, 0 when absent. */
export function confirmedCount(metrics) {
  let total = 0;
  for (const line of metrics.split(/\r?\n/)) {
    const m = /^orders_processed_total\{([^}]*)\}\s+([0-9.eE+-]+)/.exec(line);
    if (m && /outcome="confirmed"/.test(m[1])) total += Number(m[2]);
  }
  return total;
}

/** What each replica handled in a phase, as a share of the whole. */
export function shares(before, after) {
  const deltas = Object.fromEntries(Object.keys(after).map((pod) => [pod, after[pod] - (before[pod] ?? 0)]));
  const total = Object.values(deltas).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(deltas).map(([pod, d]) => [pod, total > 0 ? d / total : 0]));
}

/** The gate over the three phases: a list of problems, empty when scaling behaved. */
export function verdict(phases, { minRatio = DEFAULTS.minRatio, minShare = DEFAULTS.minShare } = {}) {
  const problems = [];
  for (const p of phases) {
    if (p.pending > 0) problems.push(`${p.name}: ${p.pending} of ${p.orders} orders never decided`);
    if (p.rejected > 0)
      problems.push(`${p.name}: ${p.rejected} orders rejected, so stock was reserved twice somewhere`);
    if (p.refused > 0) problems.push(`${p.name}: ${p.refused} orders refused by POST /orders`);
  }
  const one = phases.find((p) => p.name === 'one replica');
  const three = phases.find((p) => p.name === 'three replicas');
  if (three?.shares) {
    for (const [pod, share] of Object.entries(three.shares))
      if (share < minShare)
        problems.push(`three replicas: ${pod} handled ${(share * 100).toFixed(1)}% of the orders`);
    if (Object.keys(three.shares).length !== 3)
      problems.push(`three replicas: ${Object.keys(three.shares).length} replicas reported, not 3`);
  }
  if (one?.perSecond && three?.perSecond) {
    const ratio = three.perSecond / one.perSecond;
    if (ratio < minRatio)
      problems.push(`three replicas ran at ${ratio.toFixed(2)}x one replica's rate (gate ${minRatio}x)`);
  }
  return problems;
}

function run(command, args, { allowFail = false } = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`);
  if (result.status !== 0 && !allowFail)
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status}: ${result.stderr.trim()}`);
  return result.stdout;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs `work` over `items` with at most `limit` at a time; returns the results in order. */
export async function pool(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await work(items[i], i);
      }
    }),
  );
  return results;
}

class Cluster {
  constructor(o) {
    this.o = o;
  }

  kubectl(args, options) {
    return run('kubectl', ['--context', this.o.context, '-n', this.o.namespace, ...args], options);
  }

  async scale(replicas) {
    this.kubectl(['scale', 'deployment/order-service', `--replicas=${replicas}`]);
    this.kubectl(['rollout', 'status', 'deployment/order-service', '--timeout=300s']);
    // Ready pods are not enough: the consumer group must have rebalanced so each holds partitions.
    const until = Date.now() + 180_000;
    for (;;) {
      const members = consumerMembers(
        this.kubectl(
          [
            'exec',
            'deploy/kafka',
            '--',
            '/opt/kafka/bin/kafka-consumer-groups.sh',
            '--bootstrap-server',
            'localhost:19092',
            '--describe',
            '--group',
            'order-service',
            '--members',
          ],
          { allowFail: true },
        ),
      );
      if (groupSettled(members, replicas)) return;
      if (Date.now() > until)
        throw new Error(
          `the consumer group did not settle on ${replicas} members: ${JSON.stringify(members)}`,
        );
      await sleep(2_000);
    }
  }

  /** The running order-service pods, leaving out any that are shutting down. */
  pods() {
    const list = JSON.parse(this.kubectl(['get', 'pods', '-l', 'app=order-service', '-o', 'json']));
    return list.items
      .filter((p) => p.status?.phase === 'Running' && !p.metadata.deletionTimestamp)
      .map((p) => p.metadata.name);
  }

  /** Each running replica's confirmed-order counter, read through the API server's pod proxy. */
  confirmedByPod() {
    return Object.fromEntries(
      this.pods().map((pod) => [
        pod,
        confirmedCount(
          run('kubectl', [
            '--context',
            this.o.context,
            'get',
            '--raw',
            `/api/v1/namespaces/${this.o.namespace}/pods/${pod}:9464/proxy/metrics`,
          ]),
        ),
      ]),
    );
  }
}

/** A catalog-admin token from the local test realm; the scale and chaos runs create their products with it. */
export async function adminToken(tokenUrl) {
  const response = await fetch(tokenUrl, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: 'catalog-admin-cli',
      // The local test realm's published, dev-only secret (infrastructure/docker/keycloak).
      client_secret: 'dev-only-catalog-admin-cli-secret',
    }),
  });
  if (!response.ok) throw new Error(`Keycloak refused a catalog-admin token: HTTP ${response.status}`);
  return (await response.json()).access_token;
}

/** A product with exactly `stock` units, so the phase's orders use it up and not one more. */
async function addProduct(o, token, sku, stock) {
  const response = await fetch(`${o.service}/products/${sku}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ name: `Scalability ${sku}`, priceCents: 100, stock }),
  });
  if (!response.ok) throw new Error(`PUT /products/${sku}: HTTP ${response.status}`);
}

/**
 * Places one order as a careful client would: a request that meets a replica on its way out (a reset
 * connection or a 503 during scale-in) is sent again with the same order id, which the service turns
 * into a duplicate if the first one got through.
 */
async function place(o, order) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await fetch(`${o.service}/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': `aiqa-scale-${order.id}` },
      body: JSON.stringify(order),
    }).catch(() => undefined);
    if (response?.status === 202) return true;
    if (response && response.status < 500) return false;
    await sleep(500 * attempt);
  }
  return false;
}

/** Polls GET /orders/{id} until every order is decided or the time is up; returns when each was seen. */
async function decided(o, ids, started) {
  const status = new Map(ids.map((id) => [id, 'pending']));
  let lastDecidedMs = 0;
  const until = Date.now() + o.phaseTimeoutMs;
  for (;;) {
    const open = ids.filter((id) => status.get(id) === 'pending');
    if (open.length === 0 || Date.now() > until) break;
    await pool(open, o.concurrency, async (id) => {
      const response = await fetch(`${o.service}/orders/${id}`).catch(() => undefined);
      if (response?.ok) {
        const body = await response.json();
        if (body.status !== 'pending') {
          status.set(id, body.status);
          lastDecidedMs = Date.now() - started;
        }
      }
    });
    await sleep(1_000);
  }
  const count = (s) => [...status.values()].filter((v) => v === s).length;
  return {
    confirmed: count('confirmed'),
    rejected: count('rejected'),
    pending: count('pending'),
    lastDecidedMs,
  };
}

async function phase(o, cluster, token, name, { replicas, scaleTo }) {
  console.log(`> ${name}`);
  await cluster.scale(replicas);
  if (o.warmupOrders > 0) {
    const warmSku = `SCALE-WARM-${Date.now()}`;
    await addProduct(o, token, warmSku, o.warmupOrders);
    const warm = Array.from({ length: o.warmupOrders }, () => newOrder(warmSku));
    const ok = await pool(warm, o.concurrency, (order) => place(o, order));
    await decided(
      o,
      warm.filter((_, i) => ok[i]).map((x) => x.id),
      Date.now(),
    );
  }
  const stamp = Date.now();
  const skus = Array.from({ length: o.products }, (_, i) => `SCALE-${stamp}-${i}`);
  const orders = Array.from({ length: o.orders }, (_, i) => newOrder(skus[i % skus.length]));
  for (const sku of skus)
    await addProduct(o, token, sku, orders.filter((x) => x.lines[0].sku === sku).length);
  const before = cluster.confirmedByPod();
  const started = Date.now();
  let scaled = false;
  const accepted = await pool(orders, o.concurrency, async (order, i) => {
    // Halfway through the burst, drop to fewer replicas without waiting: the rest arrives meanwhile.
    if (scaleTo && !scaled && i >= o.orders / 2) {
      scaled = true;
      cluster.kubectl(['scale', 'deployment/order-service', `--replicas=${scaleTo}`]);
    }
    return place(o, order);
  });
  const result = await decided(
    o,
    orders.filter((_, i) => accepted[i]).map((x) => x.id),
    started,
  );
  const seconds = result.lastDecidedMs / 1000;
  const report = {
    name,
    replicas: scaleTo ? `${replicas} -> ${scaleTo}` : replicas,
    orders: o.orders,
    refused: accepted.filter((ok) => !ok).length,
    ...result,
    seconds,
    perSecond: seconds > 0 ? Math.round((result.confirmed / seconds) * 10) / 10 : 0,
  };
  // Counters of replicas that stopped are gone, so shares are only meaningful without a scale-in.
  if (!scaleTo) report.shares = shares(before, cluster.confirmedByPod());
  console.log(`  ${JSON.stringify(report)}`);
  return report;
}

export async function scaleCheck(options = {}) {
  const o = { ...DEFAULTS, ...options };
  const cluster = new Cluster(o);
  const token = await adminToken(o.tokenUrl);
  const phases = [];
  try {
    phases.push(await phase(o, cluster, token, 'one replica', { replicas: 1 }));
    phases.push(await phase(o, cluster, token, 'three replicas', { replicas: 3 }));
    phases.push(await phase(o, cluster, token, 'three to one under load', { replicas: 3, scaleTo: 1 }));
  } finally {
    // Leave the stack as the chart made it, for the steps after this one.
    await cluster.scale(1).catch((e) => console.error(`could not scale back to one replica: ${e.message}`));
  }
  const problems = verdict(phases, o);
  const file = path.join(
    ROOT,
    '.aiqa',
    'k8s',
    `scale-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ options: o, phases, problems }, null, 2)}\n`);
  console.log(`> report: ${path.relative(ROOT, file)}`);
  return { phases, problems };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const flag = (n) => (args.includes(n) ? Number(args[args.indexOf(n) + 1]) : undefined);
  const options = Object.fromEntries(
    Object.entries({
      orders: flag('--orders'),
      concurrency: flag('--concurrency'),
      minRatio: flag('--min-ratio'),
    }).filter(([, v]) => v !== undefined),
  );
  scaleCheck(options)
    .then(({ problems }) => {
      if (problems.length > 0) {
        console.error(`k8s:scale: ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
        process.exit(1);
      }
      console.log('k8s:scale: no order lost or doubled at one, three and three-to-one replicas.');
    })
    .catch((e) => {
      console.error(`k8s:scale: ${e.message}`);
      process.exit(1);
    });
}
