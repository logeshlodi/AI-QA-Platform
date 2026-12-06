import { describe, expect, it } from 'vitest';
import { fromGatling, fromJtl, fromLocust, p95, table } from '../src/tools';

describe('tool comparison parsers', () => {
  it('p95 by nearest rank', () => {
    expect(p95(Array.from({ length: 100 }, (_, i) => i + 1))).toBe(95);
    expect(Number.isNaN(p95([]))).toBe(true);
  });
  it("reads JMeter's CSV results", () => {
    const jtl = [
      'timeStamp,elapsed,label,responseCode,success',
      '1,10,POST /orders,202,true',
      '2,30,POST /orders,500,false',
      '3,5,GET /orders/:id,404,true',
      '4,250,order end to end,,true',
    ].join('\n');
    expect(fromJtl(jtl)).toEqual({ orders: 2, failedPct: (1 / 3) * 100, postP95Ms: 30, endToEndP95Ms: 250 });
  });
  it("reads Locust's stats CSV", () => {
    const csv = [
      '"Type","Name","Request Count","Failure Count","95%"',
      '"POST","POST /orders","300","0","21"',
      '"E2E","order end to end","300","3","180"',
      '"","Aggregated","1200","3","40"',
    ].join('\n');
    expect(fromLocust(csv)).toEqual({ orders: 300, failedPct: 0.25, postP95Ms: 21, endToEndP95Ms: 180 });
  });
  it("reads Gatling's report data", () => {
    const js = `var stats = { "stats": { "numberOfRequests": { "total": 400, "ko": 4 } }, "contents": { "a": { "name": "POST /orders", "stats": { "numberOfRequests": { "total": 300 }, "percentiles3": { "total": 18 } } } } };`;
    expect(fromGatling(js)).toEqual({ orders: 300, failedPct: 1, postP95Ms: 18 });
  });
  it('one table row per tool, n/a where a tool does not measure it', () => {
    expect(table([{ tool: 'gatling', orders: 300, failedPct: 1, postP95Ms: 18, seconds: 90 }])).toContain(
      '| gatling | 300 | 1.00% | 18 | n/a | 90 |',
    );
  });
});
