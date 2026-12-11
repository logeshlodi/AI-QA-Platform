import { randomBytes } from 'node:crypto';
import { z } from 'zod';

/**
 * Reads traces back from Jaeger's query API (`/api/traces/{id}`), so a spec can check the spans one
 * request left behind across HTTP, Kafka, Postgres and MongoDB.
 */

const span = z.object({
  traceID: z.string(),
  spanID: z.string(),
  operationName: z.string(),
  references: z.array(z.object({ refType: z.string(), spanID: z.string() })).default([]),
  tags: z.array(z.object({ key: z.string(), value: z.unknown() })).default([]),
  processID: z.string(),
});
export type Span = z.infer<typeof span>;

const traces = z.object({
  data: z.array(
    z.object({
      traceID: z.string(),
      spans: z.array(span),
      processes: z.record(z.string(), z.object({ serviceName: z.string() })),
    }),
  ),
});
export type Trace = z.infer<typeof traces>['data'][number];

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
      const res = await fetch(`${this.baseUrl}/api/services`);
      return res.ok ? 'ok' : `answered ${res.status}: ${(await res.text()).slice(0, 200)}`;
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause;
      return `unreachable: ${String(error)}${cause ? ` (${String(cause)})` : ''}`;
    }
  }

  /** The trace, or undefined while Jaeger has not received it yet (spans are sent in batches). */
  async trace(traceId: string): Promise<Trace | undefined> {
    const res = await fetch(`${this.baseUrl}/api/traces/${traceId}`);
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`Jaeger answered ${res.status} for trace ${traceId}`);
    return traces.parse(await res.json()).data[0];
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
