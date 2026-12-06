// Service-level objectives per endpoint, and the thresholds and metrics that report on them.
//
// Each endpoint has a latency objective (p95) and an availability objective (share of requests that
// succeed). Apdex uses the latency objective as T: a response within T satisfies, within 4T is
// tolerated, slower frustrates; Apdex = (satisfied + tolerated / 2) / all. The run history keeps
// p50/p90/p95/p99, Apdex and the error budget spent for each endpoint (src/slo.ts reads them).
import { Counter } from 'k6/metrics';

export const ENDPOINTS = {
  'POST /orders': { p95: 300, availability: 0.995 },
  'GET /orders/:id': { p95: 200, availability: 0.995 },
  'GET /customers/:id/orders': { p95: 300, availability: 0.995 },
  'PUT /products/:sku': { p95: 500, availability: 0.99 },
};
/** From POST /orders until the order reads "confirmed": what a customer waits for. */
export const END_TO_END_P95 = 2000;

const satisfied = new Counter('apdex_satisfied');
const tolerated = new Counter('apdex_tolerated');
const frustrated = new Counter('apdex_frustrated');

/** Classifies one response for Apdex. Failed requests frustrate whatever their time. */
export function observe(res, name, ok) {
  const t = ENDPOINTS[name]?.p95;
  if (!t) return;
  const tags = { name };
  if (!ok) frustrated.add(1, tags);
  else if (res.timings.duration <= t) satisfied.add(1, tags);
  else if (res.timings.duration <= 4 * t) tolerated.add(1, tags);
  else frustrated.add(1, tags);
}

// A threshold that always holds, only so the summary export keeps the tagged sub-metric.
const keep = ['count>=0'];

/**
 * Thresholds for the endpoints this run uses. `latency: false` keeps the numbers but gates on
 * correctness only (stress, breakpoint and dependency failure push past the objectives on purpose).
 */
export function sloThresholds(names, { latency = true } = {}) {
  const out = {};
  for (const name of names) {
    const slo = ENDPOINTS[name];
    out[`http_req_duration{name:${name}}`] = latency ? [`p(95)<${slo.p95}`] : ['p(95)>=0'];
    out[`http_req_failed{name:${name}}`] = latency
      ? [`rate<${(1 - slo.availability).toFixed(3)}`]
      : ['rate>=0'];
    out[`http_reqs{name:${name}}`] = keep;
    for (const m of ['apdex_satisfied', 'apdex_tolerated', 'apdex_frustrated'])
      out[`${m}{name:${name}}`] = keep;
  }
  return out;
}
