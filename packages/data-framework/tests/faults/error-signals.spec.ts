import { Jaeger, newTraceparent, tag } from '../../src/jaeger';
import { Loki } from '../../src/loki';
import { metricValue } from '../../src/metrics';
import { stack } from '../../src/stack';
import { Toxiproxy } from '../../src/toxiproxy';
import { expect, test } from '../../src/fixtures';

// Observability: an error must leave three signals an on-call engineer can join up. Postgres is cut
// off under the order service (Toxiproxy), a read fails with 503, and then:
//   - a log line in Loki carries the request's id, its trace id and what went wrong;
//   - the http_server_responses counter for that route's 5xx moves by one;
//   - Jaeger holds the request's trace, its server span marked as an error.
// In the "faults" project: cutting Postgres touches every request the service handles.

const toxiproxy = stack.toxiproxyUrl ? new Toxiproxy(stack.toxiproxyUrl) : undefined;
const loki = stack.lokiUrl ? new Loki(stack.lokiUrl) : undefined;
const jaeger = stack.jaegerUrl ? new Jaeger(stack.jaegerUrl) : undefined;

test.describe(
  'Observability: an error leaves a log line, a metric and a trace',
  { tag: ['@observability', '@resilience'] },
  () => {
    // Hooks share the test's time: the Loki wait below can take up to 90 s on a fresh stack.
    test.describe.configure({ timeout: 150_000 });

    test.beforeEach(async () => {
      test.skip(!toxiproxy || !loki || !jaeger, 'Toxiproxy, Loki or Jaeger is not part of this stack');
      // Loki answers 503 on /ready until its ingester has settled, some seconds after it starts;
      // its image has no shell for a compose healthcheck, so the wait is here.
      await expect
        .poll(() => loki!.isUp(), { message: 'Loki is ready', timeout: 90_000, intervals: [1_000] })
        .toBe(true);
    });

    test.afterEach(async () => {
      await toxiproxy?.setEnabled('postgres', true);
      await toxiproxy?.heal('postgres');
    });

    test('a read that fails because Postgres is gone can be followed by its request id', async ({
      service,
    }) => {
      const fivexx = async () =>
        metricValue(await (await service.get(stack.metricsUrl)).text(), 'http_server_responses_total', {
          route: '/orders/:id',
          status_class: '5xx',
        });
      const before = await fivexx();
      const requestId = `aiqa-signals-${crypto.randomUUID()}`;
      const { traceId, traceparent } = newTraceparent();

      await toxiproxy!.setEnabled('postgres', false);
      const failed = await service.get(`/orders/${crypto.randomUUID()}`, {
        headers: { 'x-request-id': requestId, traceparent },
      });
      expect(failed.status()).toBe(503);
      expect(failed.headers()['x-request-id']).toBe(requestId);
      await toxiproxy!.setEnabled('postgres', true);

      // The metric: one more 5xx on that route.
      expect(await fivexx()).toBe(before + 1);

      // The log: Alloy ships lines within seconds; the failure line names the request and the trace.
      await expect
        .poll(async () => (await loki!.lines('order-service', requestId)).map((l) => l.message), {
          timeout: 30_000,
          message: 'the log lines of this request reached Loki',
        })
        .toEqual(expect.arrayContaining(['dependency unavailable', 'http request']));
      const lines = await loki!.lines('order-service', requestId);
      const failure = lines.find((l) => l.message === 'dependency unavailable');
      expect(failure).toMatchObject({ requestId, traceId, method: 'GET' });
      expect(lines.find((l) => l.message === 'http request')).toMatchObject({ requestId, status: 503 });

      // The trace: the server span of this request, marked as an error.
      await expect
        .poll(async () => (await jaeger!.trace(traceId))?.spans.length ?? 0, { timeout: 30_000 })
        .toBeGreaterThan(0);
      const trace = (await jaeger!.trace(traceId))!;
      const server = trace.spans.find((s) => tag(s, 'span.kind') === 'server');
      expect(server, 'the service recorded its side of the request').toBeDefined();
      expect(tag(server!, 'http.response.status_code') ?? tag(server!, 'http.status_code')).toBe(503);
      expect(tag(server!, 'otel.status_code'), 'a 5xx marks the server span as an error').toBe('ERROR');
    });
  },
);
