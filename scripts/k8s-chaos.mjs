#!/usr/bin/env node
// Chaos in the Kubernetes stack: faults injected while orders are arriving, and a steady state that
// must hold before, during and after each one. The steady state is what the business needs:
//
//   - every order the service took is decided, and confirmed exactly once: each experiment's
//     product has exactly as much stock as there are orders, so a lost order stays pending and a
//     doubled reservation leaves a later order rejected for want of stock;
//   - stock adds up: what is left equals what was put in less what was confirmed. Every order sent is
//     asked about afterwards, including those whose client gave up: during an outage a request can
//     time out and still be taken (its message reaches Kafka later), so a timeout is not a refusal.
//     The report counts those (takenAfterRefusal) so the ambiguity stays visible;
//   - the service answers /health again within the recovery budget once the fault ends.
//
// The faults (EXPERIMENTS below): an order-service pod killed, the Kafka broker killed, and network
// delay and packet loss on the order-service pod. Network faults use `tc netem` in an ephemeral
// debug container that shares the pod's network (kubectl debug --profile=netadmin), so the cluster
// needs no chaos operator. Clients behave as careful clients do: a request that fails on the way
// (a reset connection, a 5xx) is sent again with the same order id, which the service deduplicates.
//
//   pnpm k8s:chaos                          every experiment, against the kind cluster (pnpm k8s:up first)
//   node scripts/k8s-chaos.mjs --only network-delay,service-pod-killed --orders 200
//
// The report goes to .aiqa/k8s/chaos-<time>.json (the Kubernetes workflow uploads that folder).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { newOrder } from './k8s-scale.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULTS = {
  service: 'http://localhost:30088',
  tokenUrl: 'http://localhost:30180/realms/aiqa/protocol/openid-connect/token',
  context: 'kind-aiqa',
  namespace: 'aiqa',
  orders: 300,
  concurrency: 12,
  /** How long the service may take to answer /health again once a fault ends. */
  recoveryBudgetMs: 120_000,
  /** How long every accepted order may take to be decided once the fault ends. */
  settleTimeoutMs: 180_000,
  /** How long a network fault stays on. */
  faultMs: 20_000,
  // nicolaka/netshoot (Apache-2.0): tc, iproute2 and the usual network tools in one image.
  netshootImage: 'nicolaka/netshoot:v0.14',
};

/**
 * What each experiment breaks, and when: `at` is the share of the burst sent before the fault
 * starts. A kill ends by itself (the Deployment starts a new pod); a network fault is removed after
 * DEFAULTS.faultMs.
 */
export const EXPERIMENTS = [
  {
    name: 'service-pod-killed',
    hypothesis:
      'An order-service pod killed mid-burst loses no order and doubles none; a new pod serves within the budget.',
    fault: { kind: 'kill', app: 'order-service' },
    at: 1 / 3,
  },
  {
    name: 'kafka-killed',
    hypothesis:
      'With the Kafka broker killed mid-burst, orders are still accepted (the outbox keeps them) and every one is decided once Kafka is back.',
    fault: { kind: 'kill', app: 'kafka' },
    at: 1 / 3,
  },
  {
    name: 'network-delay',
    hypothesis:
      'With 200 ms (± 50 ms) added to every packet the order-service pod sends, every order is still decided once.',
    fault: { kind: 'netem', app: 'order-service', netem: 'delay 200ms 50ms' },
    at: 1 / 4,
  },
  {
    name: 'network-loss',
    hypothesis:
      'With 10 % of the packets the order-service pod sends lost, every order is still decided once.',
    fault: { kind: 'netem', app: 'order-service', netem: 'loss 10%' },
    at: 1 / 4,
  },
];

/** The experiments named in a comma-separated list, in the list's order; all of them for none. */
export function selectExperiments(only) {
  if (!only) return EXPERIMENTS;
  const names = only
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
  const unknown = names.filter((n) => !EXPERIMENTS.some((e) => e.name === n));
  if (unknown.length > 0)
    throw new Error(
      `unknown experiment(s): ${unknown.join(', ')}; known: ${EXPERIMENTS.map((e) => e.name).join(', ')}`,
    );
  return names.map((n) => EXPERIMENTS.find((e) => e.name === n));
}

/**
 * The tc command for a netem fault on eth0, and the one that removes it. `replace` so a fault left
 * behind by an interrupted run is overwritten rather than refused.
 */
export function netemCommands(netem) {
  if (!/^(delay \d+ms( \d+ms)?|loss \d+(\.\d+)?%)$/.test(netem))
    throw new Error(`not a netem fault this script knows: ${netem}`);
  return {
    add: ['tc', 'qdisc', 'replace', 'dev', 'eth0', 'root', 'netem', ...netem.split(' ')],
    remove: ['tc', 'qdisc', 'del', 'dev', 'eth0', 'root'],
  };
}

/**
 * Why a fault cannot run on this cluster's kernel, or undefined. WSL2's kernel (Docker Desktop on
 * Windows) has no netem, so tc refuses the qdisc; such an experiment is reported as skipped, not as a
 * failure of the system under test. GitHub's Ubuntu runners have it.
 */
export function unsupported(message) {
  return /Specified qdisc kind is unknown/.test(message)
    ? "this cluster node's kernel has no netem (sch_netem), e.g. WSL2; it runs on Linux hosts such as CI"
    : undefined;
}

/**
 * The steady state, checked after an experiment: every accepted order decided and confirmed, none
 * rejected (stock was exactly enough), the product's stock equal to what confirmed orders left, and
 * the service healthy again within the budget. Returns the problems, as sentences; none is a pass.
 */
export function steadyState(result, { recoveryBudgetMs = DEFAULTS.recoveryBudgetMs } = {}) {
  const problems = [];
  const name = result.name;
  if (result.pending > 0) problems.push(`${name}: ${result.pending} order(s) taken but never decided (lost)`);
  if (result.rejected > 0)
    problems.push(
      `${name}: ${result.rejected} order(s) rejected for stock that was exactly enough (an order reserved twice)`,
    );
  if (result.stockLeft !== undefined && result.stockLeft !== result.orders - result.confirmed)
    problems.push(
      `${name}: stock left ${result.stockLeft}, expected ${result.orders - result.confirmed} (${result.orders} less ${result.confirmed} confirmed): ` +
        'an order got in that its client was told failed, or stock moved twice',
    );
  if (result.recoveredMs === undefined) problems.push(`${name}: the service did not answer /health again`);
  else if (result.recoveredMs > recoveryBudgetMs)
    problems.push(
      `${name}: the service took ${Math.round(result.recoveredMs / 1000)} s to recover, over the ${recoveryBudgetMs / 1000} s budget`,
    );
  return problems;
}

function run(command, args, { allowFail = false } = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0 && !allowFail)
    throw new Error(
      `${command} ${args.join(' ')}: ${(result.stderr || result.stdout || '').trim().split('\n')[0]}`,
    );
  return result.stdout ?? '';
}

/** Runs `work` over `items` with at most `limit` at a time; returns the results in order. */
async function pool(items, limit, work) {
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
  /** The running pods of an app, by name. */
  pods(app) {
    const list = JSON.parse(this.kubectl(['get', 'pods', '-l', `app=${app}`, '-o', 'json']));
    return list.items
      .filter((p) => p.status.phase === 'Running' && !p.metadata.deletionTimestamp)
      .map((p) => p.metadata.name);
  }
  kill(app) {
    // --wait=false: the fault is the kill; the burst keeps arriving while the new pod starts.
    this.kubectl(['delete', 'pod', '-l', `app=${app}`, '--wait=false']);
  }
  rollout(app) {
    this.kubectl(['rollout', 'status', `deployment/${app}`, '--timeout=300s']);
  }
  /**
   * Runs a command in a new ephemeral container that shares the pod's network namespace, and waits
   * for it to finish. Ephemeral containers stay listed on the pod; each gets a name of its own.
   */
  async inPodNetwork(pod, target, command) {
    const name = `chaos-${Date.now().toString(36)}`;
    this.kubectl([
      'debug',
      `pod/${pod}`,
      '-c',
      name,
      `--image=${this.o.netshootImage}`,
      '--profile=netadmin',
      `--target=${target}`,
      '--',
      ...command,
    ]);
    const until = Date.now() + 120_000;
    while (Date.now() < until) {
      const status =
        JSON.parse(this.kubectl(['get', 'pod', pod, '-o', 'json'])).status.ephemeralContainerStatuses ?? [];
      const done = status.find((s) => s.name === name)?.state?.terminated;
      if (done) {
        if (done.exitCode === 0) return;
        // The container's own output says why (tc writes its error there, not to the status).
        const said = this.kubectl(['logs', pod, '-c', name], { allowFail: true }).trim();
        throw new Error(
          `${command.join(' ')} in ${pod} exited ${done.exitCode}: ${said || done.reason || ''}`,
        );
      }
      await sleep(1_000);
    }
    throw new Error(`${command.join(' ')} in ${pod} did not finish in 120 s`);
  }
}

async function adminToken(tokenUrl) {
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

/**
 * Creates the experiment's product. Right after `pnpm k8s:up` the service can refuse a good token for
 * a little while (its first fetch of Keycloak's keys failed while Keycloak was still starting), so a
 * 401 or 5xx is tried again for up to 90 seconds before it counts.
 */
async function putProduct(o, token, sku, stock) {
  const until = Date.now() + 90_000;
  for (;;) {
    const response = await fetch(`${o.service}/products/${sku}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: `Chaos ${sku}`, priceCents: 100, stock }),
    }).catch(() => undefined);
    if (response?.ok) return;
    const retryable = !response || response.status === 401 || response.status >= 500;
    if (!retryable || Date.now() > until)
      throw new Error(`PUT /products/${sku}: ${response ? `HTTP ${response.status}` : 'no answer'}`);
    await sleep(2_000);
  }
}

async function stockOf(o, sku) {
  const response = await fetch(`${o.service}/products/${sku}`).catch(() => undefined);
  return response?.ok ? (await response.json()).stock : undefined;
}

/**
 * Places one order as a careful client would, for up to about a minute: a failure on the way is
 * sent again with the same order id, so an outage while a pod restarts is ridden out.
 */
async function place(o, order) {
  for (let attempt = 1; attempt <= 10; attempt++) {
    const response = await fetch(`${o.service}/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': `aiqa-chaos-${order.id}` },
      body: JSON.stringify(order),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
    if (response?.status === 202) return true;
    if (response && response.status < 500) return false;
    await sleep(Math.min(1_000 * attempt, 8_000));
  }
  return false;
}

/** Polls GET /orders/{id} until every order is decided or the time is up. */
async function decide(o, ids, refusedIds = new Set()) {
  const status = new Map(ids.map((id) => [id, 'pending']));
  const until = Date.now() + o.settleTimeoutMs;
  for (;;) {
    // A refused order the service does not know (404) was not taken: nothing to wait for.
    const open = ids.filter((id) => status.get(id) === 'pending');
    if (open.length === 0 || Date.now() > until) break;
    await pool(open, o.concurrency, async (id) => {
      const response = await fetch(`${o.service}/orders/${id}`).catch(() => undefined);
      if (response?.ok) {
        const body = await response.json();
        if (body.status !== 'pending') status.set(id, body.status);
      } else if (response?.status === 404 && refusedIds.has(id)) status.set(id, 'never taken');
    });
    await sleep(1_000);
  }
  const count = (s) => [...status.values()].filter((v) => v === s).length;
  const takenAfterRefusal = [...refusedIds].filter((id) =>
    ['confirmed', 'rejected'].includes(status.get(id)),
  ).length;
  return {
    confirmed: count('confirmed'),
    rejected: count('rejected'),
    pending: count('pending'),
    neverTaken: count('never taken'),
    takenAfterRefusal,
  };
}

/** Milliseconds until /health answers 200, polled every half second; undefined past the budget. */
async function recovery(o, since) {
  const until = since + o.recoveryBudgetMs * 2;
  while (Date.now() < until) {
    const response = await fetch(`${o.service}/health`, { signal: AbortSignal.timeout(2_000) }).catch(
      () => undefined,
    );
    if (response?.status === 200) return Date.now() - since;
    await sleep(500);
  }
  return undefined;
}

async function experiment(o, cluster, token, e) {
  console.log(`> ${e.name}: ${e.hypothesis}`);
  const sku = `CHAOS-${e.name}-${Date.now()}`;
  await putProduct(o, token, sku, o.orders);
  const orders = Array.from({ length: o.orders }, () => newOrder(sku));
  const commands = e.fault.kind === 'netem' ? netemCommands(e.fault.netem) : undefined;
  let faulted;
  let faultStart = 0;
  let faultEnd = 0;
  const inject = async () => {
    faultStart = Date.now();
    if (e.fault.kind === 'kill') {
      cluster.kill(e.fault.app);
      return;
    }
    const pods = cluster.pods(e.fault.app);
    for (const pod of pods) await cluster.inPodNetwork(pod, e.fault.app, commands.add);
    await sleep(o.faultMs);
    for (const pod of pods) await cluster.inPodNetwork(pod, e.fault.app, commands.remove);
    faultEnd = Date.now();
  };
  let injectError;
  const accepted = await pool(orders, o.concurrency, async (order, i) => {
    // Caught here so a fault that cannot be injected ends this experiment, not the whole run.
    if (!faulted && i >= Math.floor(o.orders * e.at))
      faulted = inject().catch((error) => {
        injectError = error;
      });
    return place(o, order);
  });
  await faulted;
  if (injectError) throw injectError;
  if (e.fault.kind === 'kill') {
    cluster.rollout(e.fault.app);
    faultEnd = Date.now();
  }
  const recoveredMs = await recovery(o, faultEnd);
  // Every order sent is followed up, not only the accepted ones: a request that timed out may still
  // have been taken (its message reached Kafka after the client stopped waiting), and a careful client
  // finds out by asking. An order the service never took answers 404 and stays "pending" here.
  const decided = await decide(
    o,
    orders.map((x) => x.id),
    new Set(orders.filter((_, i) => !accepted[i]).map((x) => x.id)),
  );
  const result = {
    name: e.name,
    hypothesis: e.hypothesis,
    orders: o.orders,
    refused: accepted.filter((ok) => !ok).length,
    ...decided,
    stockLeft: await stockOf(o, sku),
    faultSeconds: Math.round((faultEnd - faultStart) / 100) / 10,
    recoveredMs,
  };
  console.log(`  ${JSON.stringify(result)}`);
  return result;
}

export async function chaosCheck(options = {}) {
  const o = { ...DEFAULTS, ...options };
  const cluster = new Cluster(o);
  const token = await adminToken(o.tokenUrl);
  const results = [];
  for (const e of selectExperiments(o.only)) {
    try {
      results.push(await experiment(o, cluster, token, e));
    } catch (error) {
      const why = unsupported(error.message);
      if (why) {
        results.push({ name: e.name, hypothesis: e.hypothesis, skipped: why });
        console.log(`  ${e.name} skipped: ${why}`);
      } else {
        results.push({ name: e.name, hypothesis: e.hypothesis, error: error.message });
        console.error(`  ${e.name} could not run: ${error.message}`);
      }
    } finally {
      // Whatever happened, the next experiment (and the next step of the workflow) starts from a
      // stack as the chart made it: no netem left on a pod, every Deployment rolled out.
      if (e.fault.kind === 'netem')
        for (const pod of cluster.pods(e.fault.app))
          await cluster
            .inPodNetwork(pod, e.fault.app, netemCommands(e.fault.netem).remove)
            .catch(() => undefined); // nothing to remove: the fault was already taken off
      cluster.rollout(e.fault.app);
    }
  }
  const problems = results.flatMap((r) =>
    r.skipped ? [] : r.error ? [`${r.name}: could not run: ${r.error}`] : steadyState(r, o),
  );
  const file = path.join(
    ROOT,
    '.aiqa',
    'k8s',
    `chaos-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ options: o, results, problems }, null, 2)}\n`);
  console.log(`> report: ${path.relative(ROOT, file)}`);
  return { results, problems };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const value = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  const options = Object.fromEntries(
    Object.entries({
      orders: value('--orders') && Number(value('--orders')),
      concurrency: value('--concurrency') && Number(value('--concurrency')),
      only: value('--only'),
    }).filter(([, v]) => v !== undefined),
  );
  chaosCheck(options)
    .then(({ problems }) => {
      if (problems.length > 0) {
        console.error(`k8s:chaos: ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
        process.exit(1);
      }
      console.log('k8s:chaos: the steady state held through every fault.');
    })
    .catch((e) => {
      console.error(`k8s:chaos: ${e.message}`);
      process.exit(1);
    });
}
