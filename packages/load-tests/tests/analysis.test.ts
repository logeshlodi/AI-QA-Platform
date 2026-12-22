// Unit tests for load results: numbers per endpoint, run-to-run comparison and the profiles.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { capacity, capacityNote } from '../src/capacity';
import { compareRun, formatComparison, median } from '../src/compare';
import { apdex, budgetSpentPct, keyMetrics } from '../src/metrics';
import { pickProfile, PROFILES, profileTable, RANDOM_PROFILES } from '../src/profiles';

describe('per-endpoint numbers', () => {
  it('Apdex counts tolerated responses as half', () => {
    expect(apdex(80, 10, 10)).toBe(0.85);
    expect(apdex(0, 0, 0)).toBeUndefined();
  });
  it('error budget: 0.5% failures against a 99.5% objective spends all of it', () => {
    expect(budgetSpentPct(1000, 0.005, 0.995)).toBeCloseTo(100);
    expect(budgetSpentPct(1000, 0.001, 0.995)).toBeCloseTo(20);
    expect(budgetSpentPct(0, 0, 0.995)).toBeUndefined();
  });
  it('reads percentiles, Apdex and budget for each endpoint the run used', () => {
    const m = keyMetrics({
      metrics: {
        'http_req_duration{name:GET /customers/:id/orders}': {
          med: 10,
          'p(90)': 20,
          'p(95)': 30.04,
          'p(99)': 90,
        },
        'apdex_satisfied{name:GET /customers/:id/orders}': { count: 90 },
        'apdex_tolerated{name:GET /customers/:id/orders}': { count: 10 },
        'http_reqs{name:GET /customers/:id/orders}': { count: 100 },
        'http_req_failed{name:GET /customers/:id/orders}': { value: 0.001 },
        breakpoint_rate: { max: 182.37 },
        grpc_order_decided: { 'p(95)': 410.2 },
        kafka_writer_write_seconds: { 'p(95)': 12.34 },
      },
    });
    expect(m).toMatchObject({
      history_p50_ms: 10,
      history_p90_ms: 20,
      history_p95_ms: 30,
      history_p99_ms: 90,
      history_apdex: 0.95,
      history_budget_spent_pct: 20,
      breakpoint_rate: 182.4,
      grpc_decided_p95_ms: 410.2,
      kafka_write_p95_ms: 12.3,
    });
  });
});

describe('run-to-run comparison', () => {
  const steady = [100, 102, 98, 101, 99, 100].map((v) => ({ end_to_end_p95_ms: v, post_order_apdex: 0.95 }));

  it('flags a real regression: unusual and materially worse', () => {
    const r = compareRun({ end_to_end_p95_ms: 140, post_order_apdex: 0.95 }, steady);
    expect(r.verdicts.find((v) => v.metric === 'end_to_end_p95_ms')!.regression).toBe(true);
    expect(formatComparison('load', r)).toContain('REGRESSION end_to_end_p95_ms');
  });
  it('lets noise through, and an improvement never fires', () => {
    expect(compareRun({ end_to_end_p95_ms: 104 }, steady).verdicts[0]!.regression).toBe(false);
    expect(compareRun({ end_to_end_p95_ms: 60 }, steady).verdicts[0]!.regression).toBe(false);
  });
  it('knows a lower Apdex is the worse direction', () => {
    const r = compareRun({ post_order_apdex: 0.6 }, steady);
    expect(r.verdicts[0]!.regression).toBe(true);
  });
  it('one wild earlier run does not widen the band (median, not mean)', () => {
    const withOutlier = [...steady, { end_to_end_p95_ms: 2000, post_order_apdex: 0.95 }];
    expect(compareRun({ end_to_end_p95_ms: 140 }, withOutlier).verdicts[0]!.regression).toBe(true);
  });
  it('says so when there are fewer than 5 earlier runs', () => {
    const r = compareRun({ end_to_end_p95_ms: 140 }, steady.slice(0, 3));
    expect(r.enoughHistory).toBe(false);
    expect(formatComparison('spike', r)).toContain('fewer than 5');
  });
  it('median of odd and even lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

describe("capacity by Little's law", () => {
  it('in flight = rate x time; users = rate x (time + think time)', () => {
    const c = capacity({ breakpointRate: 100, normalP95Ms: 500, thinkS: 30, headroom: 0.7 });
    expect(c.safeRate).toBe(70);
    expect(c.inFlightAtSafe).toBe(35);
    expect(c.usersAtSafe).toBe(2135);
    expect(c.usersAtBreakpoint).toBe(3050);
    expect(c.ordersPerHourAtSafe).toBe(252000);
  });
  it('writes a note with its sources', () => {
    const note = capacityNote({
      breakpointRate: 100,
      normalP95Ms: 500,
      thinkS: 30,
      headroom: 0.7,
      source: 'runs',
      at: '2026-12-07',
    });
    expect(note).toContain('70.0 orders/s, 252,000 an hour');
    expect(note).toContain('From runs.');
  });
});

describe('profiles', () => {
  const scripts = path.resolve(__dirname, '..', 'scripts');
  it('every profile has its script, a gate and a place to run', () => {
    for (const p of PROFILES) {
      expect(fs.existsSync(path.join(scripts, p.script)), `${p.name}: ${p.script}`).toBe(true);
      expect(p.gate.length).toBeGreaterThan(5);
      expect(p.runs.length).toBeGreaterThan(3);
    }
  });
  it('the order-flow profiles are the ones the script knows', () => {
    const source = fs.readFileSync(path.join(scripts, 'order-flow.js'), 'utf8');
    const known = [...source.matchAll(/^ {2}(\w+): \{/gm)].map((m) => m[1]);
    for (const p of PROFILES.filter((x) => x.script === 'order-flow.js'))
      expect(known, p.name).toContain(p.name);
  });
  it('the dependency-failure chaos fits inside the run and the phases', () => {
    const deps = PROFILES.find((p) => p.name === 'deps')!;
    for (const c of deps.chaos!) expect(c.atS + c.forS).toBeLessThanOrEqual(180); // k6 marks "recovered" from 240 s
    expect(deps.lostCheck).toBe(true);
  });
  it('random picks any profile that fits a pipeline run, first to last', () => {
    const names = RANDOM_PROFILES.map((p) => p.name);
    for (const left of ['breakpoint', 'soak', 'browser']) expect(names).not.toContain(left);
    expect(pickProfile(() => 0).name).toBe(names[0]);
    expect(pickProfile(() => 0.999).name).toBe(names.at(-1));
  });
  it('lists every profile', () => {
    for (const p of PROFILES) expect(profileTable()).toContain(p.name);
  });
});
