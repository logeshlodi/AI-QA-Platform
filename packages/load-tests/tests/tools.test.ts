// Unit tests for the parsers that compare k6, JMeter, Gatling and Locust on the same scenario.
import { describe, expect, it } from 'vitest';
import { fromGatling, fromJtl, fromLocust, p95, table } from '../src/tools';

describe('tool comparison parsers', () => {
  it('p95 by nearest rank', () => {
    expect(p95(Array.from({ length: 100 }, (_, i) => i + 1))).toBe(95);
    expect(Number.isNaN(p95([]))).toBe(true);
  });
  it("reads JMeter's CSV results", () => {
    const jtl = [
      'timeStamp,elapsed,label,responseCode,responseMessage,success',
      '1,10,POST /orders,202,Accepted,true',
      '2,30,POST /orders,500,Internal,false',
      '3,5,GET /orders/:id,404,Not Found,true',
      '4,250,order end to end,,"Number of samples in transaction : 2, number of failing samples : 0",true',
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
  it("reads Gatling's HTML report table", () => {
    const html =
      '<table><tbody><tr id="req_post" data-parent="ROOT"> <td class="total col-1"><span class="ellipsed-name">POST /orders</span></td> <td class="value total col-2">300</td> <td class="value ok col-3">297</td> <td class="value ko col-4">3</td> <td class="value ko col-5">0</td> <td class="value total col-6">5</td> <td class="value total col-7">2</td> <td class="value total col-8">3</td> <td class="value total col-9">4</td> <td class="value total col-10">7</td> <td class="value total col-11">29</td> </tr><tr id="req_get" data-parent="ROOT"> <td class="total col-1"><span class="ellipsed-name">GET /orders/:id</span></td> <td class="value total col-2">100</td> <td class="value ok col-3">99</td> <td class="value ko col-4">1</td> <td class="value ko col-5">0</td> <td class="value total col-6">5</td> <td class="value total col-7">2</td> <td class="value total col-8">3</td> <td class="value total col-9">4</td> <td class="value total col-10">5</td> <td class="value total col-11">29</td> </tr></tbody></table>';
    expect(fromGatling(html)).toEqual({ orders: 300, failedPct: 1, postP95Ms: 7 });
  });
  it('one table row per tool, n/a where a tool does not measure it', () => {
    expect(table([{ tool: 'gatling', orders: 300, failedPct: 1, postP95Ms: 18, seconds: 90 }])).toContain(
      '| gatling | 300 | 1.00% | 18 | n/a | 90 |',
    );
  });
});
