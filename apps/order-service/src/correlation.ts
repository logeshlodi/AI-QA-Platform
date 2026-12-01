import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

/**
 * Correlation ids: how one test's requests are found again in the service's logs and traces.
 *
 * A caller (a test, the web app, another service) sends `x-request-id` and the W3C `traceparent`.
 * The service keeps the request id for the whole request, writes it on every log line, sends it back
 * in the response, and passes it on in the headers of the Kafka and RabbitMQ messages it publishes, so
 * the consumer's log lines carry it too. Loki finds every line of one test with `|= "<request id>"`;
 * Tempo finds the trace by the trace id inside `traceparent`.
 */

const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const TRACEPARENT = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/;
const ZERO_TRACE = '0'.repeat(32);

/** The caller's request id when it is safe to log (short, no spaces or control characters), else a new one. */
export function requestIdFrom(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  return value && REQUEST_ID.test(value) ? value : randomUUID();
}

/** The trace id inside a W3C traceparent header, or undefined when it is missing or malformed. */
export function traceIdFrom(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  const id = value ? TRACEPARENT.exec(value.trim().toLowerCase())?.[1] : undefined;
  return id && id !== ZERO_TRACE ? id : undefined;
}

interface RequestContext {
  requestId: string;
  /** The caller's trace id, used in logs when this service is not exporting traces itself. */
  callerTraceId?: string;
}

const store = new AsyncLocalStorage<RequestContext>();

/** Runs `fn` with this request id (and the caller's trace id) available to every log line inside it. */
export const withRequestContext = <T>(context: RequestContext, fn: () => T): T => store.run(context, fn);

export const currentRequestId = (): string | undefined => store.getStore()?.requestId;
export const callerTraceId = (): string | undefined => store.getStore()?.callerTraceId;

/** Header to add to an outgoing message so its consumer logs the same request id. */
export const requestIdHeader = (): Record<string, string> => {
  const id = currentRequestId();
  return id ? { 'x-request-id': id } : {};
};
