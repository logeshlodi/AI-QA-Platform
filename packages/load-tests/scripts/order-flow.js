// k6 load tests of the order service over HTTP, one script for every profile:
//   pnpm perf:load <profile>   (packages/load-tests/src/run.ts runs it in k6's Docker image)
// Load the order service only, never a public site.
//
// Workload model. Three kinds of traffic, in the proportions a shop sees, each an open model
// (arrival rate: new work starts on schedule however slow the system is, as real customers do; a
// closed model of looping users slows down with the system and hides how bad it gets, see `closed`):
//   - customers placing an order and waiting for the outcome           1.0 x the profile's rate
//   - customers looking through their order history (2 pages)          0.5 x
//   - an admin repricing a product (the one authenticated call)        0.02 x
// Customers come from data/customers.csv, a different one for each iteration.
//
// PROFILE: smoke | pr | load | stress | spike | soak | breakpoint | volume | deps | closed | http2
import exec from 'k6/execution';
import { check, sleep } from 'k6';
import crypto from 'k6/crypto';
import http from 'k6/http';
import { Rate, Trend } from 'k6/metrics';
import { BASE, PROFILE } from './lib/config.js';
import { nextCustomer } from './lib/data.js';
import {
  anOrder,
  browseHistory,
  confirmed,
  placeAndAwait,
  repriceProduct,
  stockProducts,
} from './lib/orders.js';
import { END_TO_END_P95, ENDPOINTS, observe, sloThresholds } from './lib/slo.js';

const ALL = Object.keys(ENDPOINTS);
const MIX = { browse: 0.5, catalog: 0.02 };
const EDGE = __ENV.EDGE_URL || 'https://edge:8443';
const SOAK_MIN = Number(__ENV.SOAK_MINUTES || 120);

// ---- shapes ---------------------------------------------------------------------------------------

/** Orders a second over time, for a ramping-arrival-rate executor. */
const stages = (...pairs) => pairs.map(([target, duration]) => ({ target, duration }));
const seconds = (d) => Number(/^(\d+)s$/.exec(d)?.[1] ?? Number(/^(\d+)m$/.exec(d)?.[1]) * 60);

/** The target rate at a moment of the test, from the stages: what the breakpoint run had reached. */
export function rateAt(startRate, stageList, elapsedS) {
  let from = startRate;
  let t = 0;
  for (const s of stageList) {
    const d = seconds(s.duration);
    if (elapsedS <= t + d) return from + ((s.target - from) * (elapsedS - t)) / d;
    from = s.target;
    t += d;
  }
  return from;
}

/** The three traffic kinds at the same shape, scaled by their share. */
function mix(shape, { browse = true, catalog = true } = {}) {
  const scaled = (f) =>
    shape.executor === 'constant-arrival-rate'
      ? { ...shape, rate: Math.max(1, Math.round(shape.rate * f * 60)), timeUnit: '1m' }
      : {
          ...shape,
          startRate: Math.round(shape.startRate * f * 60),
          timeUnit: '1m',
          stages: shape.stages.map((s) => ({ ...s, target: Math.round(s.target * f * 60) })),
        };
  const less = (n) => ({
    preAllocatedVUs: Math.max(2, Math.ceil(shape.preAllocatedVUs * n)),
    maxVUs: Math.max(5, Math.ceil(shape.maxVUs * n)),
  });
  return {
    orders: { ...shape, exec: 'placeOrders' },
    ...(browse ? { history: { ...scaled(MIX.browse), ...less(0.3), exec: 'browse' } } : {}),
    ...(catalog ? { catalog: { ...scaled(MIX.catalog), ...less(0.05), exec: 'catalog' } } : {}),
  };
}

const arrival = (rate, duration, vus = [10, 100]) => ({
  executor: 'constant-arrival-rate',
  rate,
  timeUnit: '1s',
  duration,
  preAllocatedVUs: vus[0],
  maxVUs: vus[1],
});
const ramp = (startRate, stageList, vus) => ({
  executor: 'ramping-arrival-rate',
  startRate,
  timeUnit: '1s',
  preAllocatedVUs: vus[0],
  maxVUs: vus[1],
  stages: stageList,
});

// Correctness under every profile: requests succeed and accepted orders are confirmed.
const CORRECT = { orders_confirmed: ['rate>0.99'], checks: ['rate>0.99'] };
const E2E = { order_end_to_end: [`p(95)<${END_TO_END_P95}`] };
const keepE2E = (tag) => ({ [`order_end_to_end{${tag}}`]: ['p(95)>=0'] });

const BREAKPOINT = stages([30, '1m'], ...Array.from({ length: 27 }, (_, i) => [40 + i * 10, '30s']));

const PROFILES = {
  // Is everything wired up? A trickle of orders for 30 seconds. Every CI run.
  smoke: {
    scenarios: mix(arrival(2, '30s', [5, 20])),
    thresholds: { ...CORRECT, ...E2E, ...sloThresholds(ALL) },
  },
  // Every pull request: a minute at 5 orders a second, each endpoint held to its objective.
  pr: {
    scenarios: mix(arrival(5, '1m', [10, 50])),
    thresholds: { ...CORRECT, ...E2E, ...sloThresholds(ALL) },
  },
  // Expected busy-hour traffic: ramp to 20 orders a second, hold, ramp down.
  load: {
    scenarios: mix(ramp(2, stages([20, '1m'], [20, '2m'], [0, '30s']), [20, 200])),
    thresholds: { ...CORRECT, ...E2E, ...sloThresholds(ALL) },
  },
  // Past expected traffic, to 150 orders a second: gated on correctness only. An order may take longer
  // than k6 waits for it (it is "late", not wrong); the runner checks every accepted order reached the
  // database (lost_orders = 0). Latency is recorded, not gated (docs/load-testing.md).
  stress: {
    scenarios: mix(ramp(10, stages([50, '1m'], [100, '1m'], [150, '1m'], [0, '30s']), [50, 800])),
    thresholds: { checks: ['rate>0.99'], ...sloThresholds(ALL, { latency: false }) },
  },
  // 2 a second, then 10 times that within 10 s for 30 s, then back. Survives the burst, and two
  // minutes after it (phase "recovered") orders are back inside their objective.
  spike: {
    scenarios: mix(ramp(2, stages([2, '30s'], [20, '10s'], [20, '30s'], [2, '10s'], [2, '120s']), [20, 300])),
    thresholds: {
      ...CORRECT,
      'order_end_to_end{phase:recovered}': [`p(95)<${END_TO_END_P95}`],
      ...keepE2E('phase:spike'),
      ...sloThresholds(ALL, { latency: false }),
    },
  },
  // Normal traffic (12 a second, 60% of busy hour) for two hours: no leak, no slow drift. The runner
  // compares the first and last 15 minutes and the service's memory (src/soak.ts).
  soak: {
    scenarios: mix(arrival(12, `${SOAK_MIN}m`, [20, 200])),
    thresholds: {
      ...CORRECT,
      ...E2E,
      ...keepE2E('window:first'),
      ...keepE2E('window:last'),
      ...sloThresholds(ALL),
    },
  },
  // Up 10 orders a second every 30 s until it breaks: more than 5% errors, or a customer waiting
  // over 5 s, stops the run. breakpoint_rate is the highest rate at which orders were still confirmed
  // within their objective.
  breakpoint: {
    scenarios: { orders: { ...ramp(20, BREAKPOINT, [50, 1500]), exec: 'placeOrders' } },
    thresholds: {
      orders_confirmed: [{ threshold: 'rate>0.95', abortOnFail: true, delayAbortEval: '20s' }],
      order_end_to_end: [{ threshold: 'p(95)<5000', abortOnFail: true, delayAbortEval: '20s' }],
      breakpoint_rate: ['max>=0'],
      ...sloThresholds(['POST /orders', 'GET /orders/:id'], { latency: false }),
    },
  },
  // A million orders in the database (the runner seeds them): reading an order and paging through a
  // customer's history stay inside their objectives at that size, with new orders still coming in.
  volume: {
    scenarios: {
      orders: { ...arrival(5, '3m', [5, 50]), exec: 'placeOrders' },
      reads: { ...arrival(30, '3m', [10, 100]), exec: 'readSeeded' },
      history: { ...arrival(15, '3m', [10, 100]), exec: 'browseSeeded' },
    },
    thresholds: {
      ...CORRECT,
      ...E2E,
      ...sloThresholds(['POST /orders', 'GET /orders/:id', 'GET /customers/:id/orders']),
    },
  },
  // 10 orders a second for 5 minutes while the runner stops Kafka (60 to 90 s) and then Postgres
  // (150 to 180 s). Refusals (503) are allowed while Kafka is down; an accepted order that never
  // reaches the database is not (the runner counts them: lost_orders must be 0), and a minute after
  // the last restart (phase "recovered") orders are back inside their objective.
  deps: {
    scenarios: { orders: { ...arrival(10, '5m', [30, 400]), exec: 'placeOrders' } },
    thresholds: {
      'order_end_to_end{phase:recovered}': [`p(95)<${END_TO_END_P95}`],
      ...keepE2E('phase:outage'),
      ...sloThresholds(['POST /orders', 'GET /orders/:id'], { latency: false }),
    },
  },
  // The closed model, for comparison: 20 customers looping with think time and pacing. Throughput
  // falls when the system slows down, which is why the other profiles use arrival rates.
  closed: {
    scenarios: { customers: { executor: 'constant-vus', vus: 20, duration: '2m', exec: 'customerJourney' } },
    thresholds: {
      ...CORRECT,
      ...E2E,
      ...sloThresholds(['POST /orders', 'GET /orders/:id', 'GET /customers/:id/orders']),
    },
  },
  // The smoke traffic through the TLS edge (Caddy), checked to travel over HTTP/2.
  http2: {
    scenarios: { orders: { ...arrival(5, '1m', [10, 50]), exec: 'placeOrdersHttp2' } },
    thresholds: {
      ...CORRECT,
      ...E2E,
      http2_requests: ['rate>0.99'],
      ...sloThresholds(['POST /orders', 'GET /orders/:id']),
    },
  },
};
if (!PROFILES[PROFILE])
  throw new Error(`Unknown PROFILE "${PROFILE}". Use one of: ${Object.keys(PROFILES).join(', ')}`);

export const options = {
  scenarios: PROFILES[PROFILE].scenarios,
  // Any breach makes k6 exit with code 99, which fails the build.
  thresholds: PROFILES[PROFILE].thresholds,
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  // Every metric carries the profile, so Grafana can show one profile's runs.
  tags: { profile: PROFILE },
  insecureSkipTLSVerify: PROFILE === 'http2', // the edge's certificate is Caddy's local CA
};

// ---- the work -------------------------------------------------------------------------------------

const breakpointRate = new Trend('breakpoint_rate');
const http2Requests = new Rate('http2_requests');
const since = () => exec.instance.currentTestRunDuration / 1000;

/** Which part of the run this iteration belongs to, for the profiles judged in phases. */
function phase() {
  const t = since();
  if (PROFILE === 'spike') return t < 30 ? 'before' : t < 80 ? 'spike' : t < 140 ? 'recovering' : 'recovered';
  if (PROFILE === 'deps') return t < 60 ? 'before' : t < 240 ? 'outage' : 'recovered';
  if (PROFILE === 'soak') return t < 15 * 60 ? 'first' : t > (SOAK_MIN - 15) * 60 ? 'last' : 'middle';
  return undefined;
}

export function setup() {
  return { products: stockProducts() };
}

export function placeOrders({ products }) {
  const p = phase();
  const tags = !p ? {} : PROFILE === 'soak' ? { window: p } : { phase: p };
  // Dependency failure: an order accepted during an outage may take minutes; the runner checks it
  // reached the database, so k6 waits only long enough to time the normal case.
  const status = placeAndAwait(anOrder(products, nextCustomer()), {
    tags,
    windowS: PROFILE === 'deps' ? 15 : 10,
  });
  if (status === 'refused') return;
  // deps and stress: a late order is not a wrong one; the runner counts lost orders after the run.
  const lateIsFine = PROFILE === 'deps' || PROFILE === 'stress';
  if (!lateIsFine) confirmed.add(status === 'confirmed');
  check(status, { 'order confirmed': (s) => s === 'confirmed' || (lateIsFine && s === 'late') });
  if (PROFILE === 'breakpoint' && status === 'confirmed')
    breakpointRate.add(
      rateAt(
        20,
        BREAKPOINT.map((s) => s),
        since(),
      ),
    );
}

export const browse = () => browseHistory(nextCustomer());
export const catalog = ({ products }) => repriceProduct(products);

export function placeOrdersHttp2({ products }) {
  const order = anOrder(products, nextCustomer());
  const status = placeAndAwait(order, { base: EDGE });
  confirmed.add(status === 'confirmed');
  const res = http.get(`${EDGE}/orders/${order.id}`, { tags: { name: 'GET /orders/:id' } });
  http2Requests.add(res.proto === 'HTTP/2.0');
}

/** Closed model: browse, think, order, wait for it, think; at most one journey every 8 s. */
export function customerJourney({ products }) {
  const started = Date.now();
  const customer = nextCustomer();
  browseHistory(customer, 1);
  sleep(1 + Math.random() * 2); // think time
  confirmed.add(placeAndAwait(anOrder(products, customer)) === 'confirmed');
  sleep(2 + Math.random() * 3);
  sleep(Math.max(0, 8 - (Date.now() - started) / 1000)); // pacing
}

// ---- volume: the seeded million -----------------------------------------------------------------

/** The same id the seed gives order or customer n (src/volume.ts): an MD5, shaped as a v4 UUID. */
export function seededId(kind, n) {
  const h = crypto.md5(`vol-${kind}-${n}`, 'hex').split('');
  h[12] = '4';
  h[16] = '8';
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
const SEEDED_ORDERS = Number(__ENV.VOLUME_ORDERS || 1_000_000);
const SEEDED_CUSTOMERS = 10_000;
const any = (n) => 1 + Math.floor(Math.random() * n);

export function readSeeded() {
  const res = http.get(`${BASE}/orders/${seededId('order', any(SEEDED_ORDERS))}`, {
    tags: { name: 'GET /orders/:id' },
  });
  observe(res, 'GET /orders/:id', check(res, { 'seeded order found (200)': (r) => r.status === 200 }));
}
export const browseSeeded = () => browseHistory(seededId('customer', any(SEEDED_CUSTOMERS) - 1), 3);
