import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { capacityFromResults, keyMetrics, otherContainers, soakWindowStart } from '../src/run';

// Shape of k6's --summary-export file: trends carry their summaryTrendStats, rates a value,
// counters a count. Tagged sub-metrics appear under their threshold names.
const summary = {
  metrics: {
    order_end_to_end: { avg: 180.2, med: 151.37, 'p(95)': 402.44, max: 900 },
    'http_req_duration{name:POST /orders}': { 'p(95)': 12.345 },
    'http_req_duration{name:GET /orders/:id}': { 'p(95)': 8.01 },
    http_req_failed: { value: 0.0025, passes: 1, fails: 399 },
    orders_confirmed: { value: 0.995 },
    dropped_iterations: { count: 3, rate: 0.1 },
  },
};

describe('keyMetrics', () => {
  it('picks the numbers worth a trend, rounded, with rates as percentages', () => {
    expect(keyMetrics(summary)).toEqual({
      end_to_end_p50_ms: 151.4,
      end_to_end_p95_ms: 402.4,
      post_order_p95_ms: 12.3,
      get_order_p95_ms: 8,
      failed_requests_pct: 0.25,
      unconfirmed_orders_pct: 0.5,
      dropped_orders: 3,
    });
  });

  it('a run with nothing dropped or failed records zeros, and leaves out what k6 did not report', () => {
    expect(
      keyMetrics({ metrics: { http_req_failed: { value: 0 }, orders_confirmed: { value: 1 } } }),
    ).toEqual({
      failed_requests_pct: 0,
      unconfirmed_orders_pct: 0,
      dropped_orders: 0,
    });
  });
});

describe('otherContainers', () => {
  it('names what runs beside the stack, and only that', () => {
    const ps = 'aiqa-stack-kafka-1\r\naiqa-control-plane\naiqa-stack-order-service-1\n\nbuildkit\n';
    expect(otherContainers(ps)).toEqual(['aiqa-control-plane', 'buildkit']);
    expect(otherContainers('aiqa-stack-kafka-1\n')).toEqual([]);
  });
});

describe('soak memory window', () => {
  it('starts half-way through a full soak, after the 40-minute warm-up', () => {
    expect(soakWindowStart(125)).toEqual({ minutes: 62.5, judged: true });
    expect(soakWindowStart(60)).toEqual({ minutes: 40, judged: true });
    expect(soakWindowStart(50)).toEqual({ minutes: 40, judged: true });
  });

  it('reports but does not judge a soak too short to get past the warm-up', () => {
    expect(soakWindowStart(30)).toEqual({ minutes: 15, judged: false });
    expect(soakWindowStart(1)).toEqual({ minutes: 1, judged: false });
  });
});

describe('capacity from a results folder', () => {
  it('reads the breakpoint rate and the soak p95 from k6 summaries', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capacity-'));
    try {
      for (const [profile, metrics] of [
        ['breakpoint', { breakpoint_rate: { max: 265.5 } }],
        ['soak', { order_end_to_end: { med: 29, 'p(95)': 32, 'p(99)': 36 } }],
      ] as const) {
        fs.mkdirSync(path.join(dir, profile));
        fs.writeFileSync(path.join(dir, profile, 'summary.json'), JSON.stringify({ metrics }));
      }
      expect(capacityFromResults(dir)).toEqual({ breakpointRate: 265.5, normalP95Ms: 32, normal: 'soak' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('says what is missing', () => {
    expect(capacityFromResults(path.join(os.tmpdir(), 'no-such-capacity-dir'))).toEqual({
      breakpointRate: undefined,
      normalP95Ms: undefined,
      normal: undefined,
    });
  });
});
