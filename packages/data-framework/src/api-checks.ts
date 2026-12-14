/**
 * Checks every response a functional test gets from the order service, without the test asking:
 *
 * - its schema: the status must be one the service's OpenAPI document lists for that operation, and
 *   the body must match it. The document is built from the zod schemas the service validates with
 *   (apps/order-service/src/api.ts), so this is the zod contract, seen from the client's side.
 * - its time, against the endpoint's latency objective: the same table the k6 load profiles gate on
 *   (packages/load-tests/scripts/lib/slo.js, kept equal by a unit test). One functional call is not a
 *   p95, so a call fails only when it is slower than 4 × the objective: Apdex's "frustrated".
 *
 * The fixture (fixtures.ts) attaches every call's verdict to the report as api-checks.json and fails
 * the test on a schema problem or a frustrated call. The faults project, where slowness is the point,
 * and a test annotated `{ type: 'api-checks', description: 'off' }` only report. A test annotated
 * `{ type: 'api-checks', description: 'schema only' }` is still failed for a schema problem, but its
 * slow calls are only reported: a burst of simultaneous calls measures queueing, not one customer's wait.
 */
import type { APIResponse } from '@playwright/test';
import type { ContractChecker, OpenApiDocument } from './openapi';

/** Latency (p95, ms) and availability objectives per endpoint: mirrors packages/load-tests/scripts/lib/slo.js. */
export const ENDPOINT_SLOS: Record<string, { p95: number; availability: number }> = {
  'POST /orders': { p95: 300, availability: 0.995 },
  'GET /orders/:id': { p95: 200, availability: 0.995 },
  'GET /customers/:id/orders': { p95: 300, availability: 0.995 },
  'PUT /products/:sku': { p95: 500, availability: 0.99 },
};

export type Apdex = 'satisfied' | 'tolerated' | 'frustrated';

/** Apdex with the objective as T: within T satisfied, within 4T tolerated, slower frustrated. */
export function apdexOf(ms: number, p95: number): Apdex {
  if (ms <= p95) return 'satisfied';
  return ms <= 4 * p95 ? 'tolerated' : 'frustrated';
}

interface PathParameter {
  name: string;
  in: string;
  schema?: { format?: string; pattern?: string };
}

/**
 * What one `{name}` segment of a template may be: a UUID for `format: uuid`, the declared pattern, or
 * any segment. A path whose segment breaks the declared format is not that operation (the service
 * answers it as an unknown route), so it is left unchecked like any undocumented path.
 */
function segmentPattern(document: OpenApiDocument, template: string, name: string): string {
  const operations = Object.values(document.paths[template] ?? {}) as { parameters?: PathParameter[] }[];
  const parameter = operations
    .flatMap((o) => o.parameters ?? [])
    .find((p) => p.in === 'path' && p.name === name);
  if (parameter?.schema?.format === 'uuid') return '[0-9a-fA-F-]{36}';
  if (parameter?.schema?.pattern) return parameter.schema.pattern.replace(/^\^/, '').replace(/\$$/, '');
  return '[^/]+';
}

/** The document's path template a concrete path matches ("/orders/abc" → "/orders/{id}"), if any. */
export function templateOf(document: OpenApiDocument, path: string): string | undefined {
  const bare = path.split('?')[0]!;
  const templates = Object.keys(document.paths);
  if (templates.includes(bare)) return bare;
  return templates.find((t) => {
    const pattern = t
      .split(/(\{[^}]+\})/)
      .map((part) =>
        part.startsWith('{')
          ? `(?:${segmentPattern(document, t, part.slice(1, -1))})`
          : part.replace(/[.*+?^$()|[\]\\]/g, '\\$&'),
      )
      .join('');
    return new RegExp(`^${pattern}$`).test(bare);
  });
}

/** "GET /orders/{id}" → "GET /orders/:id", the key the SLO table uses. */
export const sloKey = (method: string, template: string) =>
  `${method.toUpperCase()} ${template.replace(/\{([^}]+)\}/g, ':$1')}`;

export interface CheckedCall {
  method: string;
  path: string;
  /** The document's template, or undefined for a path the service does not document. */
  template?: string;
  status: number;
  ms: number;
  slo?: { p95: number; apdex: Apdex };
  problems: string[];
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'fetch'] as const;
type Call = (url: unknown, options?: { method?: string } & Record<string, unknown>) => Promise<APIResponse>;

export class ApiChecks {
  readonly calls: CheckedCall[] = [];
  private readonly pending: Promise<void>[] = [];

  constructor(private readonly contract: ContractChecker) {}

  /** The same request context, with every call's answer checked as it comes back. */
  wrap<T extends object>(request: T): T {
    return new Proxy(request, {
      get: (target, prop, receiver) => {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (typeof value !== 'function') return value;
        if (!(METHODS as readonly (string | symbol)[]).includes(prop))
          return (value as (...a: unknown[]) => unknown).bind(target);
        return async (url: unknown, options: { method?: string } & Record<string, unknown> = {}) => {
          const started = performance.now();
          const response = await (value as Call).call(target, url, options);
          const ms = Math.round(performance.now() - started);
          const method = (prop === 'fetch' ? (options.method ?? 'GET') : String(prop)).toUpperCase();
          // The final URL when a redirect was followed (a 303 answers for its target), else the one asked.
          this.pending.push(this.record(method, response.url() || String(url), response, ms));
          return response;
        };
      },
    });
  }

  private async record(method: string, url: string, response: APIResponse, ms: number): Promise<void> {
    // The base only lets a relative URL parse; it is never fetched, and only the path is kept.
    const path = new URL(url, 'https://relative.invalid').pathname;
    const template = templateOf(this.contract.document, path);
    const call: CheckedCall = { method, path, status: response.status(), ms, problems: [] };
    this.calls.push(call);
    // An undocumented path or method (a test probing what is not there, such as TRACE /orders) has
    // no contract to check against; the test asserts what such a call should get.
    if (!template || !this.contract.document.paths[template]?.[method.toLowerCase()]) return;
    call.template = template;
    const objective = ENDPOINT_SLOS[sloKey(method, template)];
    if (objective) call.slo = { p95: objective.p95, apdex: apdexOf(ms, objective.p95) };
    const type = response.headers()['content-type'] ?? '';
    // A stream (Server-Sent Events) is read by the test as it arrives, and plain text (the GraphQL
    // SDL) has no JSON schema to hold it to; both are left to the test.
    if (type.startsWith('text/event-stream') || type.startsWith('text/plain')) return;
    try {
      call.problems = (await this.contract.check(method, template, response)).problems;
    } catch (error) {
      call.problems = [`the body could not be read: ${(error as Error).message.split('\n')[0]}`];
    }
  }

  /** Every call, checked; waits for checks still running. */
  async settle(): Promise<CheckedCall[]> {
    await Promise.all(this.pending);
    return this.calls;
  }

  /**
   * One line per call that breaks the contract or is frustrated, in the repository's error format.
   * With `latency: false`, only the contract problems.
   */
  async violations({ latency = true }: { latency?: boolean } = {}): Promise<string[]> {
    const out: string[] = [];
    for (const c of await this.settle()) {
      const name = `${c.method} ${c.path} → ${c.status}`;
      for (const p of c.problems)
        out.push(
          `${name} — ${p} breaks "every response matches the OpenAPI document": a client built from the document would misread it. Document the answer or fix it.`,
        );
      if (latency && c.slo?.apdex === 'frustrated')
        out.push(
          `${name} — ${c.ms} ms breaks "within 4 × its ${c.slo.p95} ms objective": a customer gives up on an answer this slow. Find what made this call slow (the trace of this request id).`,
        );
    }
    return out;
  }
}
