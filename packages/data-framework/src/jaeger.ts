import { randomBytes } from 'node:crypto';
import { z } from 'zod';

/**
 * Reads traces back from Jaeger's query API, so a spec can check the spans one request left behind
 * across HTTP, Kafka, Postgres and MongoDB. Jaeger 2.21 and later serve traces only through the
 * OTLP-based API at `/api/v3`; the older `/api/services` and `/api/traces` routes answer 404. The
 * answer is turned into the span-and-reference shape below, which is what the trace checks read.
 */

export interface Span {
  traceID: string;
  spanID: string;
  operationName: string;
  references: { refType: string; spanID: string }[];
  tags: { key: string; value: unknown }[];
  processID: string;
}

export interface Trace {
  traceID: string;
  spans: Span[];
  processes: Record<string, { serviceName: string }>;
}

// An OTLP attribute value: exactly one of these is set. 64-bit integers arrive as strings in JSON.
interface AnyValue {
  stringValue?: string;
  boolValue?: boolean;
  intValue?: string | number;
  doubleValue?: number;
  arrayValue?: { values?: AnyValue[] };
}
const anyValue: z.ZodType<AnyValue> = z.lazy(() =>
  z.object({
    stringValue: z.string().optional(),
    boolValue: z.boolean().optional(),
    intValue: z.union([z.string(), z.number()]).optional(),
    doubleValue: z.number().optional(),
    arrayValue: z.object({ values: z.array(anyValue).optional() }).optional(),
  }),
);
const attributes = z.array(z.object({ key: z.string(), value: anyValue.optional() })).default([]);

const otlpTrace = z.object({
  resourceSpans: z
    .array(
      z.object({
        resource: z.object({ attributes }).optional(),
        scopeSpans: z
          .array(
            z.object({
              spans: z
                .array(
                  z.object({
                    traceId: z.string(),
                    spanId: z.string(),
                    parentSpanId: z.string().optional(),
                    name: z.string(),
                    kind: z.union([z.number(), z.string()]).optional(),
                    // 0 unset, 1 ok, 2 error; some encoders write the enum names instead.
                    status: z.object({ code: z.union([z.number(), z.string()]).optional() }).optional(),
                    attributes,
                  }),
                )
                .default([]),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
});

/** The HTTP gateway wraps each answer in `result`; accept the bare document too. */
const v3Answer = z.union([z.object({ result: otlpTrace }).transform((a) => a.result), otlpTrace]);

/** OTLP JSON gives ids in hex; some encoders use base64, as in the protobuf form. Either way, hex. */
export function hexId(id: string): string {
  return /^[0-9a-f]+$/i.test(id) ? id.toLowerCase() : Buffer.from(id, 'base64').toString('hex');
}

const plain = (value: AnyValue | undefined): unknown => {
  if (!value) return undefined;
  if (value.stringValue !== undefined) return value.stringValue;
  if (value.boolValue !== undefined) return value.boolValue;
  if (value.intValue !== undefined) return Number(value.intValue);
  if (value.doubleValue !== undefined) return value.doubleValue;
  return value.arrayValue?.values?.map(plain);
};

// Span kinds by their OTLP number, and as the enum names some encoders write instead.
const KINDS = ['unspecified', 'internal', 'server', 'client', 'producer', 'consumer'];
const kindName = (kind: number | string | undefined): string | undefined => {
  if (kind === undefined) return undefined;
  const name = typeof kind === 'number' ? KINDS[kind] : kind.replace(/^SPAN_KIND_/, '').toLowerCase();
  return name === 'unspecified' ? undefined : name;
};

const STATUSES = ['UNSET', 'OK', 'ERROR'];
const statusName = (code: number | string | undefined): string | undefined => {
  if (code === undefined) return undefined;
  const name = typeof code === 'number' ? STATUSES[code] : code.replace(/^STATUS_CODE_/, '');
  return name === 'UNSET' ? undefined : name;
};

/**
 * One trace from Jaeger's `/api/v3/traces/{id}` answer, in the span-and-reference shape: each
 * resource becomes a process named by its `service.name`, the parent becomes a CHILD_OF reference
 * and the span kind becomes the `span.kind` tag, as Jaeger's older API gave them.
 */
export function fromOtlp(answer: unknown): Trace | undefined {
  const document = v3Answer.parse(answer);
  const processes: Trace['processes'] = {};
  const spans: Span[] = [];
  document.resourceSpans.forEach((resource, i) => {
    const processID = `p${i + 1}`;
    const service = resource.resource?.attributes.find((a) => a.key === 'service.name');
    processes[processID] = { serviceName: String(plain(service?.value) ?? 'unknown') };
    for (const scope of resource.scopeSpans)
      for (const s of scope.spans) {
        const kind = kindName(s.kind);
        spans.push({
          traceID: hexId(s.traceId),
          spanID: hexId(s.spanId),
          operationName: s.name,
          references: s.parentSpanId ? [{ refType: 'CHILD_OF', spanID: hexId(s.parentSpanId) }] : [],
          tags: [
            ...s.attributes.map((a) => ({ key: a.key, value: plain(a.value) })),
            ...(kind ? [{ key: 'span.kind', value: kind }] : []),
            // As Jaeger's UI shows it: "ERROR" when the span recorded a failure.
            ...(statusName(s.status?.code)
              ? [{ key: 'otel.status_code', value: statusName(s.status?.code) }]
              : []),
          ],
          processID,
        });
      }
  });
  return spans.length > 0 ? { traceID: spans[0]!.traceID, spans, processes } : undefined;
}

/** A fresh W3C traceparent, sampled, and its trace id. */
export function newTraceparent(): { traceId: string; traceparent: string } {
  const traceId = randomBytes(16).toString('hex');
  return { traceId, traceparent: `00-${traceId}-${randomBytes(8).toString('hex')}-01` };
}

export class Jaeger {
  constructor(private readonly baseUrl: string) {}

  /**
   * 'ok' once the query API answers, otherwise what it answered or why it could not be reached, so a
   * spec that waits on it fails with the reason rather than with a bare false.
   */
  async health(): Promise<string> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v3/services`);
      return res.ok ? 'ok' : `answered ${res.status}: ${(await res.text()).slice(0, 200)}`;
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause;
      return `unreachable: ${String(error)}${cause ? ` (${String(cause)})` : ''}`;
    }
  }

  /** The trace, or undefined while Jaeger has not received it yet (spans are sent in batches). */
  async trace(traceId: string): Promise<Trace | undefined> {
    const res = await fetch(`${this.baseUrl}/api/v3/traces/${traceId}`);
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`Jaeger answered ${res.status} for trace ${traceId}: ${await res.text()}`);
    return fromOtlp(await res.json());
  }
}

export const tag = (s: Span, key: string): unknown => s.tags.find((t) => t.key === key)?.value;

/** The span's parent within the trace (CHILD_OF), or undefined for the root. */
export const parentOf = (trace: Trace, s: Span): Span | undefined => {
  const ref = s.references.find((r) => r.refType === 'CHILD_OF');
  return ref && trace.spans.find((candidate) => candidate.spanID === ref.spanID);
};

/** True when `ancestor` is on the path from `s` up to the root. */
export function descendsFrom(trace: Trace, s: Span, ancestor: Span): boolean {
  for (let p = parentOf(trace, s); p; p = parentOf(trace, p)) if (p.spanID === ancestor.spanID) return true;
  return false;
}
