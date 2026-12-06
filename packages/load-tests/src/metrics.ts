/**
 * The numbers of a k6 run worth a trend line in the run history: per-endpoint percentiles, Apdex and
 * error budget, the end-to-end wait, and each protocol's own measure. Lower is better for all of
 * them except Apdex and the breakpoint rate (named so: *_apdex, breakpoint_rate).
 */
export interface K6Summary {
  metrics: Record<string, Record<string, number | undefined> | undefined>;
}

export const ENDPOINTS: Record<string, { slug: string; availability: number }> = {
  'POST /orders': { slug: 'post_order', availability: 0.995 },
  'GET /orders/:id': { slug: 'get_order', availability: 0.995 },
  'GET /customers/:id/orders': { slug: 'history', availability: 0.995 },
  'PUT /products/:sku': { slug: 'put_product', availability: 0.99 },
};

const round = (v: number | undefined, places = 1) =>
  v === undefined || Number.isNaN(v) ? undefined : Math.round(v * 10 ** places) / 10 ** places;

/** Apdex from the satisfied, tolerated and frustrated counts; undefined without requests. */
export function apdex(satisfied = 0, tolerated = 0, frustrated = 0): number | undefined {
  const all = satisfied + tolerated + frustrated;
  return all ? (satisfied + tolerated / 2) / all : undefined;
}

/**
 * Share of the error budget a run spent: failed / (allowed failure rate x requests). 100 means the
 * whole budget for this many requests; over 100, the availability objective was missed.
 */
export function budgetSpentPct(
  requests: number,
  failedRate: number,
  availability: number,
): number | undefined {
  if (!requests) return undefined;
  return ((failedRate * requests) / ((1 - availability) * requests)) * 100;
}

export function keyMetrics(summary: K6Summary): Record<string, number> {
  const m = summary.metrics;
  const out: Record<string, number | undefined> = {
    end_to_end_p50_ms: round(m.order_end_to_end?.med),
    end_to_end_p95_ms: round(m.order_end_to_end?.['p(95)']),
    end_to_end_p99_ms: round(m.order_end_to_end?.['p(99)']),
    failed_requests_pct: round((m.http_req_failed?.value ?? 0) * 100, 2),
    unconfirmed_orders_pct: m.orders_confirmed
      ? round((1 - (m.orders_confirmed.value ?? 1)) * 100, 2)
      : undefined,
    // Orders k6 could not start because every virtual user was busy: the system fell behind.
    dropped_orders: m.dropped_iterations?.count ?? 0,
    auth_token_fetches: m.auth_token_fetches?.count,
    breakpoint_rate: round(m.breakpoint_rate?.max),
    http2_share_pct: m.http2_requests ? round((m.http2_requests.value ?? 0) * 100) : undefined,
    grpc_place_p95_ms: round(m['grpc_req_duration{name:PlaceOrder}']?.['p(95)']),
    grpc_decided_p95_ms: round(m.grpc_order_decided?.['p(95)']),
    ws_decided_p95_ms: round(m.ws_order_decided?.['p(95)']),
    ws_connect_p95_ms: round(m.ws_connecting?.['p(95)']),
    rabbitmq_notified_p95_ms: round(m.rabbitmq_notified?.['p(95)']),
    rabbitmq_publish_p95_ms: round(m.rabbitmq_publish_receipt?.['p(95)']),
    // A time metric despite its name: the summary export has it in ms.
    kafka_write_p95_ms: round(m.kafka_writer_write_seconds?.['p(95)']),
    end_to_end_recovered_p95_ms: round(m['order_end_to_end{phase:recovered}']?.['p(95)']),
  };
  for (const [name, { slug, availability }] of Object.entries(ENDPOINTS)) {
    const d = m[`http_req_duration{name:${name}}`];
    if (!d) continue;
    out[`${slug}_p50_ms`] = round(d.med);
    out[`${slug}_p90_ms`] = round(d['p(90)']);
    out[`${slug}_p95_ms`] = round(d['p(95)']);
    out[`${slug}_p99_ms`] = round(d['p(99)']);
    const a = apdex(
      m[`apdex_satisfied{name:${name}}`]?.count,
      m[`apdex_tolerated{name:${name}}`]?.count,
      m[`apdex_frustrated{name:${name}}`]?.count,
    );
    out[`${slug}_apdex`] = round(a, 3);
    const reqs = m[`http_reqs{name:${name}}`]?.count ?? 0;
    out[`${slug}_budget_spent_pct`] = round(
      budgetSpentPct(reqs, m[`http_req_failed{name:${name}}`]?.value ?? 0, availability),
    );
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as Record<string, number>;
}

/** Metrics where a higher value is the better one. */
export const higherIsBetter = (metric: string) =>
  metric.endsWith('_apdex') || metric === 'breakpoint_rate' || metric === 'http2_share_pct';
