#!/usr/bin/env node
// Synthetic monitoring of our own running stack: what a customer and an operator do, end to end, on
// a schedule, timed step by step, and alerted on when it fails or stops reporting.
//
//   1. ready        the order service answers /readyz
//   2. token        Keycloak issues a catalog-admin token
//   3. stock        the probe product (SYNTHETIC-PROBE) is topped up
//   4. order        an order is accepted (202)
//   5. decided      it is confirmed within 30 seconds
//   6. web          the web app answers /healthz (when WEB_URL is set)
//
// Each run pushes to the Pushgateway (AIQA_PUSHGATEWAY), job "synthetic":
//   aiqa_synthetic_success              1 or 0
//   aiqa_synthetic_step_seconds{step}   how long each step took
//   aiqa_synthetic_last_run_seconds     when it ran (unix time)
// Prometheus's rules (files/prometheus/synthetic.rules.yml) fire SyntheticProbeFailing when the last
// run failed and SyntheticProbeSilent when no run has reported for 40 minutes.
//
// In the Kubernetes stack a CronJob runs it every 15 minutes (templates/synthetic.yaml). By hand,
// against the Docker stack:  AIQA_PUSHGATEWAY=http://localhost:9091 pnpm synthetic:stack
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const DEFAULTS = {
  service: process.env.ORDER_SERVICE_URL ?? 'http://localhost:8088',
  tokenUrl: process.env.AUTH_TOKEN_URL ?? 'http://localhost:8180/realms/aiqa/protocol/openid-connect/token',
  web: process.env.WEB_URL,
  pushgateway: process.env.AIQA_PUSHGATEWAY,
  sku: 'SYNTHETIC-PROBE',
  decideWithinMs: 30_000,
};

/** The Prometheus text a run pushes: success, each step's duration, and when it ran. */
export function metricsText(result) {
  const lines = [
    '# HELP aiqa_synthetic_success 1 when the last synthetic run passed every step, 0 when one failed.',
    '# TYPE aiqa_synthetic_success gauge',
    `aiqa_synthetic_success ${result.ok ? 1 : 0}`,
    '# HELP aiqa_synthetic_step_seconds How long each step of the last synthetic run took.',
    '# TYPE aiqa_synthetic_step_seconds gauge',
    ...result.steps.map(
      (s) => `aiqa_synthetic_step_seconds{step="${s.name}",ok="${s.ok}"} ${(s.ms / 1000).toFixed(3)}`,
    ),
    '# HELP aiqa_synthetic_last_run_seconds When the last synthetic run finished (unix time).',
    '# TYPE aiqa_synthetic_last_run_seconds gauge',
    `aiqa_synthetic_last_run_seconds ${Math.round(result.finishedAt / 1000)}`,
  ];
  return `${lines.join('\n')}\n`;
}

/** Runs the steps in order, stopping at the first that fails; returns what happened. */
export async function runSteps(steps, now = Date.now) {
  const done = [];
  for (const [name, step] of steps) {
    const started = now();
    try {
      await step();
      done.push({ name, ok: true, ms: now() - started });
    } catch (error) {
      done.push({ name, ok: false, ms: now() - started, error: error.message });
      return { ok: false, steps: done, failed: name, error: error.message, finishedAt: now() };
    }
  }
  return { ok: true, steps: done, finishedAt: now() };
}

async function expectStatus(response, want, what) {
  if (response.status !== want)
    throw new Error(`${what} → ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}

export async function probe(options = {}) {
  const o = { ...DEFAULTS, ...options };
  let token;
  const order = {
    id: randomUUID(),
    customerId: randomUUID(),
    currency: 'USD',
    totalCents: 100,
    lines: [{ sku: o.sku, quantity: 1, unitPriceCents: 100 }],
  };
  const steps = [
    ['ready', async () => expectStatus(await fetch(`${o.service}/readyz`), 200, 'GET /readyz')],
    [
      'token',
      async () => {
        const response = await expectStatus(
          await fetch(o.tokenUrl, {
            method: 'POST',
            body: new URLSearchParams({
              grant_type: 'client_credentials',
              client_id: 'catalog-admin-cli',
              // The local test realm's published, dev-only secret (infrastructure/docker/keycloak).
              client_secret:
                process.env.AIQA_CLIENT_SECRET_CATALOG_ADMIN_CLI ?? 'dev-only-catalog-admin-cli-secret',
            }),
          }),
          200,
          'token',
        );
        token = (await response.json()).access_token;
      },
    ],
    [
      'stock',
      async () => {
        const response = await fetch(`${o.service}/products/${o.sku}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ name: 'Synthetic probe', priceCents: 100, stock: 1_000 }),
        });
        if (![200, 201].includes(response.status))
          await expectStatus(response, 200, `PUT /products/${o.sku}`);
      },
    ],
    [
      'order',
      async () =>
        expectStatus(
          await fetch(`${o.service}/orders`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-request-id': `aiqa-synthetic-${order.id}` },
            body: JSON.stringify(order),
          }),
          202,
          'POST /orders',
        ),
    ],
    [
      'decided',
      async () => {
        const until = Date.now() + o.decideWithinMs;
        while (Date.now() < until) {
          const response = await fetch(`${o.service}/orders/${order.id}`);
          if (response.ok) {
            const { status } = await response.json();
            if (status === 'confirmed') return;
            throw new Error(`the order was ${status}, not confirmed`);
          }
          await new Promise((r) => setTimeout(r, 500));
        }
        throw new Error(`the order was not decided within ${o.decideWithinMs / 1000} s`);
      },
    ],
  ];
  if (o.web)
    steps.push(['web', async () => expectStatus(await fetch(`${o.web}/healthz`), 200, 'GET web /healthz')]);

  const result = await runSteps(steps);
  if (o.pushgateway) {
    const pushed = await fetch(`${o.pushgateway}/metrics/job/synthetic/target/stack`, {
      method: 'PUT',
      body: metricsText(result),
    }).catch((e) => ({ ok: false, status: e.message }));
    // A failed push is reported but does not fail the probe: SyntheticProbeSilent catches it.
    if (!pushed.ok) console.error(`synthetic: could not push to ${o.pushgateway}: ${pushed.status}`);
  }
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  probe()
    .then((result) => {
      for (const s of result.steps)
        console.log(
          `${s.ok ? 'ok  ' : 'FAIL'} ${s.name.padEnd(8)} ${s.ms} ms${s.error ? `  ${s.error}` : ''}`,
        );
      if (!result.ok) {
        console.error(`synthetic: failed at "${result.failed}": ${result.error}`);
        process.exit(1);
      }
      console.log('synthetic: every step passed.');
    })
    // An error outside the steps (the push, a bug here) still ends the run as a failure, with its reason.
    .catch((error) => {
      console.error(`synthetic: ${error.message}`);
      process.exit(1);
    });
}
