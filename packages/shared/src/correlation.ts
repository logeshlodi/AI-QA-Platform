import { randomBytes } from 'node:crypto';

/**
 * Correlation ids for the tests' HTTP calls. Each test (each attempt) gets one request id and one trace
 * id; every call it makes sends `x-request-id: <request id>` and a W3C `traceparent` with that trace id
 * and a new span id. The order service logs the request id on every line and passes it on through
 * Kafka, so Loki finds a test's whole story with `|= "<request id>"` and Tempo finds its trace.
 */
export interface Correlation {
  requestId: string;
  traceId: string;
}

/** One structured log line for one API call. Bodies are never logged; query strings are dropped. */
export interface ApiCallLog {
  at: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  requestId: string;
  traceId: string;
  spanId: string;
  error?: string;
}

const hex = (bytes: number) => randomBytes(bytes).toString('hex');

export function newCorrelation(prefix = 'aiqa'): Correlation {
  return { requestId: `${prefix}-${hex(8)}`, traceId: hex(16) };
}

export const traceparent = (traceId: string, spanId: string) => `00-${traceId}-${spanId}-01`;

/** The path of a URL without its query string, for logs (queries can hold names and ids). */
export function pathOf(url: string): string {
  try {
    return new URL(url, 'http://relative.invalid').pathname;
  } catch {
    return url.split('?')[0] ?? url;
  }
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'fetch'] as const;
type Options = { headers?: Record<string, string>; method?: string } & Record<string, unknown>;
type Response = { status(): number };

/**
 * Wraps a Playwright APIRequestContext (or anything with the same methods) so every call sends the
 * correlation headers and reports one ApiCallLog to `onCall`. Other members pass through unchanged.
 * Headers a caller sets itself win over the correlation headers.
 */
export function correlated<T extends object>(
  request: T,
  correlation: Correlation,
  onCall: (log: ApiCallLog) => void,
): T {
  return new Proxy(request, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== 'function') return value;
      if (!(METHODS as readonly (string | symbol)[]).includes(prop))
        return (value as (...a: unknown[]) => unknown).bind(target);
      return async (url: unknown, options: Options = {}) => {
        const spanId = hex(8);
        const headers = {
          'x-request-id': correlation.requestId,
          traceparent: traceparent(correlation.traceId, spanId),
          ...options.headers,
        };
        const method = (prop === 'fetch' ? (options.method ?? 'GET') : String(prop)).toUpperCase();
        const address =
          typeof url === 'string' ? url : String((url as { url?: () => string })?.url?.() ?? url);
        const started = performance.now();
        const entry = (status: number, error?: string): ApiCallLog => ({
          at: new Date().toISOString(),
          method,
          path: pathOf(address),
          status,
          ms: Math.round(performance.now() - started),
          requestId: correlation.requestId,
          traceId: correlation.traceId,
          spanId,
          ...(error ? { error } : {}),
        });
        try {
          const response = (await (value as (u: unknown, o: Options) => Promise<Response>).call(target, url, {
            ...options,
            headers,
          })) as Response;
          onCall(entry(response.status()));
          return response;
        } catch (error) {
          onCall(entry(0, (error as Error).message.split('\n')[0]));
          throw error;
        }
      };
    },
  });
}

interface TestInfoLike {
  annotations: { type: string; description?: string }[];
  attach(name: string, options: { body: string; contentType: string }): Promise<void>;
}

/**
 * For a Playwright fixture: a correlation for this test, recorded as an annotation (the HTML report
 * shows it) and, when `done` is called after the test, attached as `correlation.json` with the
 * calls as `api-calls.jsonl` (Allure shows both; the report merger turns them into Loki and Tempo links).
 */
export function testCorrelation(testInfo: TestInfoLike): {
  correlation: Correlation;
  record: (log: ApiCallLog) => void;
  done: () => Promise<void>;
} {
  const correlation = newCorrelation();
  const calls: ApiCallLog[] = [];
  testInfo.annotations.push({ type: 'request-id', description: correlation.requestId });
  return {
    correlation,
    record: (log) => calls.push(log),
    done: async () => {
      await testInfo.attach('correlation.json', {
        body: JSON.stringify({ ...correlation, calls: calls.length }),
        contentType: 'application/json',
      });
      if (calls.length)
        await testInfo.attach('api-calls.jsonl', {
          body: `${calls.map((c) => JSON.stringify(c)).join('\n')}\n`,
          contentType: 'application/x-ndjson',
        });
    },
  };
}
