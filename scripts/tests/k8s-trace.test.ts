// Unit tests for k8s-trace.mjs: one request followed to Loki and Tempo through Grafana.
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain ESM script with no type declarations
import { grafanaUrls, lokiLines, newProbe, tempoSpans } from '../k8s-trace.mjs';

describe('k8s:trace: one request followed to Loki and Tempo', () => {
  it('asks Grafana for the request id in Loki and the trace id in Tempo', () => {
    const probe = newProbe();
    expect(probe.requestId).toMatch(/^aiqa-trace-check-[0-9a-f]{12}$/);
    expect(probe.traceId).toMatch(/^[0-9a-f]{32}$/);
    const urls = grafanaUrls('http://g.test/', probe, 1_000_000);
    expect(decodeURIComponent(new URL(urls.loki).searchParams.get('query')!)).toBe(
      `{app="order-service"} |= "${probe.requestId}"`,
    );
    expect(urls.tempo).toBe(`http://g.test/api/datasources/proxy/uid/tempo/api/traces/${probe.traceId}`);
  });

  it('reads the lines and the spans out of the two answers', () => {
    expect(
      lokiLines({
        data: {
          result: [
            {
              values: [
                ['1', 'a'],
                ['2', 'b'],
              ],
            },
          ],
        },
      }),
    ).toEqual(['a', 'b']);
    expect(lokiLines({})).toEqual([]);
    expect(
      tempoSpans({ batches: [{ scopeSpans: [{ spans: [{ name: 'GET' }, { name: 'pg.query' }] }] }] }),
    ).toEqual(['GET', 'pg.query']);
    expect(tempoSpans({ resourceSpans: [{ scopeSpans: [{ spans: [{ name: 'x' }] }] }] })).toEqual(['x']);
  });
});
