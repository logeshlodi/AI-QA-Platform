import { describe, expect, it } from 'vitest';
import { descendsFrom, fromOtlp, hexId, parentOf, tag } from '../../src/jaeger';

// Jaeger's /api/v3/traces/{id} answer, cut down to what the trace checks read: two spans of one
// service, the second a child of the first, as the HTTP gateway sends them (wrapped in `result`).
const TRACE = '5b8efff798038103d269b633813fc60c';
const answer = {
  result: {
    resourceSpans: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: 'order-service' } }] },
        scopeSpans: [
          {
            spans: [
              {
                traceId: TRACE,
                spanId: 'eee19b7ec3c1b174',
                parentSpanId: 'aaaaaaaaaaaaaaaa',
                name: 'POST /orders',
                kind: 2,
                attributes: [{ key: 'http.response.status_code', value: { intValue: '202' } }],
              },
              {
                traceId: TRACE,
                spanId: 'eee19b7ec3c1b175',
                parentSpanId: 'eee19b7ec3c1b174',
                name: 'orders.placed process',
                kind: 'SPAN_KIND_CONSUMER',
                attributes: [{ key: 'messaging.system', value: { stringValue: 'kafka' } }],
              },
            ],
          },
        ],
      },
    ],
  },
};

describe("Jaeger's OTLP answer as spans and references", () => {
  it('names the process, links each span to its parent and keeps the kind as a tag', () => {
    const trace = fromOtlp(answer)!;
    expect(trace.traceID).toBe(TRACE);
    expect(Object.values(trace.processes)).toEqual([{ serviceName: 'order-service' }]);
    const [server, consumer] = trace.spans;
    expect(tag(server!, 'span.kind')).toBe('server');
    expect(tag(consumer!, 'span.kind')).toBe('consumer');
    expect(tag(server!, 'http.response.status_code')).toBe(202);
    expect(server!.references).toEqual([{ refType: 'CHILD_OF', spanID: 'aaaaaaaaaaaaaaaa' }]);
    expect(parentOf(trace, consumer!)).toBe(server);
    expect(descendsFrom(trace, consumer!, server!)).toBe(true);
  });

  it("keeps a span's error status as the otel.status_code tag, and leaves unset out", () => {
    const withStatus = structuredClone(answer);
    const [first, second] = withStatus.result.resourceSpans[0]!.scopeSpans[0]!.spans as Record<
      string,
      unknown
    >[];
    first!.status = { code: 2 };
    second!.status = { code: 'STATUS_CODE_UNSET' };
    const [server, consumer] = fromOtlp(withStatus)!.spans;
    expect(tag(server!, 'otel.status_code')).toBe('ERROR');
    expect(tag(consumer!, 'otel.status_code')).toBeUndefined();
  });

  it('reads the bare document too, and gives nothing for a trace with no spans', () => {
    expect(fromOtlp(answer.result)?.spans).toHaveLength(2);
    expect(fromOtlp({ result: { resourceSpans: [] } })).toBeUndefined();
  });

  it('turns base64 ids, as the protobuf form writes them, into hex', () => {
    expect(hexId(Buffer.from('eee19b7ec3c1b174', 'hex').toString('base64'))).toBe('eee19b7ec3c1b174');
    expect(hexId('EEE19B7EC3C1B174')).toBe('eee19b7ec3c1b174');
  });
});
