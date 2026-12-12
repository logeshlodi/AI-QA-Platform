import { anOrder, type Order } from '@aiqa/test-data-engine';
import { descendsFrom, Jaeger, newTraceparent, parentOf, tag, type Span, type Trace } from '../../src/jaeger';
import { stack } from '../../src/stack';
import { expect, freshProducts, test } from '../../src/fixtures';

// Distributed tracing: one order, sent with the test's own traceparent, must leave one trace in
// Jaeger that follows it from the HTTP request, across Kafka, into the consumer and its Postgres and
// MongoDB calls. A missing link (a header not passed on, a span started outside the context) shows
// as a span with no parent or a second trace.

const jaeger = stack.jaegerUrl ? new Jaeger(stack.jaegerUrl) : undefined;

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

const kind = (s: Span) => tag(s, 'span.kind');
// Newer semantic conventions say db.system.name, older ones db.system.
const dbSystem = (s: Span) => tag(s, 'db.system.name') ?? tag(s, 'db.system');

test.describe('Distributed tracing (OpenTelemetry to Jaeger)', { tag: ['@flow', '@observability'] }, () => {
  test.beforeEach(async () => {
    test.skip(!jaeger, 'Jaeger is not part of this stack');
    await expect.poll(() => jaeger!.health(), { message: 'Jaeger answers' }).toBe('ok');
  });

  test('an order leaves one trace from the HTTP request through Kafka to Postgres and MongoDB', async ({
    playwright,
    seed,
    stockProducts,
  }) => {
    test.setTimeout(60_000);
    const { traceId, traceparent } = newTraceparent();
    const callerSpanId = traceparent.split('-')[2]!;
    const order = anOrder(seed)
      .from(await stockProducts(freshProducts(seed, 1, { stock: 5 })))
      .build();

    const api = await playwright.request.newContext({
      baseURL: stack.serviceUrl,
      extraHTTPHeaders: { traceparent },
    });
    try {
      expect((await api.post('/orders', { data: body(order) })).status()).toBe(202);
    } finally {
      await api.dispose();
    }

    // Spans arrive in batches, and the consumer's come a little after the request's.
    let trace: Trace | undefined;
    await expect
      .poll(
        async () => {
          trace = await jaeger!.trace(traceId);
          return (
            trace?.spans.some(
              (s) =>
                s.operationName === 'orders.placed process' &&
                trace!.spans.some((d) => dbSystem(d) === 'mongodb' && descendsFrom(trace!, d, s)),
            ) ?? false
          );
        },
        { timeout: 45_000, message: 'the consumer and its MongoDB call reached Jaeger' },
      )
      .toBe(true);
    const t = trace!;

    // One service, one trace.
    expect(Object.values(t.processes).map((p) => p.serviceName)).toContain('order-service');
    expect(new Set(t.spans.map((s) => s.traceID))).toEqual(new Set([traceId]));

    // The request's server span hangs off the caller's span: the test's traceparent was honoured.
    const server = t.spans.find(
      (s) => kind(s) === 'server' && s.references.some((r) => r.spanID === callerSpanId),
    );
    expect(server, 'a server span whose parent is the caller').toBeDefined();

    // The consumer picked the context up from the Kafka headers: its span is below the request.
    const consumer = t.spans.find((s) => s.operationName === 'orders.placed process')!;
    expect(kind(consumer)).toBe('consumer');
    expect(descendsFrom(t, consumer, server!)).toBe(true);

    // The database calls made while handling the message are its children, not separate traces.
    const below = (system: string) =>
      t.spans.filter((s) => dbSystem(s) === system && descendsFrom(t, s, consumer));
    expect(below('postgresql').length, 'Postgres spans under the consumer').toBeGreaterThan(0);
    expect(below('mongodb').length, 'MongoDB spans under the consumer').toBeGreaterThan(0);

    // Only the caller's span is outside the trace: every other span's parent is in it.
    const orphans = t.spans.filter((s) => s !== server && s.references.length > 0 && !parentOf(t, s));
    expect(orphans.map((s) => s.operationName)).toEqual([]);
  });
});
