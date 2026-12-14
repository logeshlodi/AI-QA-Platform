import { createHash } from 'node:crypto';

/**
 * The HTTP behaviour a client relies on beyond status codes: conditional requests (ETag), a quota per
 * client (429 with Retry-After and RateLimit headers), a Link header to the next page, and Server-Sent
 * Events. Each helper here is plain logic, unit-tested in tests/http-behaviour.test.ts; main.ts wires
 * them into the routes, and packages/data-framework/tests/http/http-behaviour.spec.ts checks them
 * against the running service.
 */

/** A strong ETag for a response body: the same bytes always give the same tag. */
export function etagOf(body: string): string {
  return `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
}

/**
 * Whether an If-None-Match header matches this ETag (RFC 9110 §13.1.2): `*`, or a list that holds
 * the tag. A weak `W/` prefix is ignored, as the weak comparison for GET requires.
 */
export function matchesIfNoneMatch(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  if (header.trim() === '*') return true;
  return header
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .includes(etag);
}

export interface Quota {
  allowed: boolean;
  /** Requests left in the current window. */
  remaining: number;
  /** Seconds until the window starts again (what Retry-After says on a 429). */
  resetSeconds: number;
}

/**
 * A fixed-window quota per client: `limit` requests a window. Only callers that name themselves with
 * `x-client-id` are counted, the way an API gateway counts per API key; the load tests send none, so
 * their throughput is not capped by it.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { startedAt: number; used: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  take(client: string, now = Date.now()): Quota {
    let window = this.windows.get(client);
    if (!window || now - window.startedAt >= this.windowMs) {
      window = { startedAt: now, used: 0 };
      this.windows.set(client, window);
    }
    const resetSeconds = Math.max(1, Math.ceil((window.startedAt + this.windowMs - now) / 1000));
    if (window.used >= this.limit) return { allowed: false, remaining: 0, resetSeconds };
    window.used += 1;
    return { allowed: true, remaining: this.limit - window.used, resetSeconds };
  }

  /** The headers every counted response carries (IETF draft "RateLimit header fields"). */
  headers(quota: Quota): Record<string, string> {
    return {
      'ratelimit-limit': String(this.limit),
      'ratelimit-remaining': String(quota.remaining),
      'ratelimit-reset': String(quota.resetSeconds),
    };
  }
}

/** A client id safe to use as a map key and to log: short, no spaces or control characters. */
export function clientIdFrom(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  return value && /^[A-Za-z0-9._:-]{1,64}$/.test(value) ? value : undefined;
}

/** `Link: <url>; rel="next"` (RFC 8288), or nothing on the last page. */
export function nextLink(path: string, params: Record<string, string | undefined>): string | undefined {
  if (!params.after) return undefined;
  const query = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return `<${path}?${query.toString()}>; rel="next"`;
}

/** One Server-Sent Event, as the text/event-stream format writes it (each data line prefixed). */
export function sseEvent(event: string, data: unknown, id?: string): string {
  const lines = JSON.stringify(data)
    .split('\n')
    .map((line) => `data: ${line}`);
  return [...(id ? [`id: ${id}`] : []), `event: ${event}`, ...lines, '', ''].join('\n');
}

/** API versions this service answers. Unversioned paths mean the current one. */
export const API_VERSIONS = ['1'] as const;
export const CURRENT_VERSION = '1';

export type ResolvedVersion = { ok: true; path: string; version: string } | { ok: false; error: string };

/**
 * The version a request asks for, from a `/v<n>` path prefix or an `api-version` header, and the
 * path without the prefix, so the routes stay written once. A version this service does not have is
 * an error rather than a silent fallback: a client built for v2 must not be answered as if by v2.
 */
export function resolveVersion(url: string, header: string | string[] | undefined): ResolvedVersion {
  const fromHeader = Array.isArray(header) ? header[0] : header;
  const prefix = /^\/v(\d+)(\/.*|$)/.exec(url);
  const fromPath = prefix?.[1];
  const path = prefix ? prefix[2] || '/' : url;
  if (fromPath && fromHeader && fromPath !== fromHeader.trim())
    return { ok: false, error: `the path asks for v${fromPath} and api-version for ${fromHeader}` };
  const version = fromPath ?? fromHeader?.trim() ?? CURRENT_VERSION;
  if (!(API_VERSIONS as readonly string[]).includes(version))
    return { ok: false, error: `api version ${version} is not supported; use ${API_VERSIONS.join(', ')}` };
  return { ok: true, path, version };
}

/**
 * Whether an If-Match header lets a write go ahead (RFC 9110 §13.1.1): `*` when the resource exists,
 * or a list holding its current ETag. The comparison is strong: a weak `W/` tag never matches, since
 * it does not promise the bytes are the same. `etag` is undefined when there is no resource yet.
 */
export function matchesIfMatch(header: string, etag: string | undefined): boolean {
  if (etag === undefined) return false;
  if (header.trim() === '*') return true;
  return header
    .split(',')
    .map((tag) => tag.trim())
    .includes(etag);
}

export type OrderListQuery =
  | {
      ok: true;
      limit: number;
      after?: string;
      status?: 'confirmed' | 'rejected';
      oldestFirst: boolean;
    }
  | { ok: false; error: string };

/**
 * The query of GET /customers/{id}/orders: ?limit=1..100 (20), ?after=<next>, ?status=confirmed|rejected,
 * ?sort=-createdAt (newest first, the default) or createdAt (oldest first). Anything else is refused
 * by name rather than ignored, so a typo (?stauts=) does not quietly return everything.
 */
export function parseOrderListQuery(query: URLSearchParams): OrderListQuery {
  const known = new Set(['limit', 'after', 'status', 'sort']);
  const unknown = [...query.keys()].filter((k) => !known.has(k));
  if (unknown.length) return { ok: false, error: `unknown query parameter: ${unknown.join(', ')}` };
  const limit = Number(query.get('limit') ?? 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    return { ok: false, error: 'limit must be a whole number from 1 to 100' };
  const status = query.get('status') ?? undefined;
  if (status !== undefined && status !== 'confirmed' && status !== 'rejected')
    return { ok: false, error: 'status must be confirmed or rejected' };
  const sort = query.get('sort') ?? '-createdAt';
  if (sort !== '-createdAt' && sort !== 'createdAt')
    return { ok: false, error: 'sort must be createdAt (oldest first) or -createdAt (newest first)' };
  return {
    ok: true,
    limit,
    ...(query.get('after') ? { after: query.get('after')! } : {}),
    ...(status ? { status } : {}),
    oldestFirst: sort === 'createdAt',
  };
}

export interface CsvProduct {
  line: number;
  sku: string;
  name: string;
  priceCents: number;
  stock: number;
}

export const PRODUCT_CSV_HEADER = 'sku,name,priceCents,stock';

/**
 * A product CSV upload: the header line `sku,name,priceCents,stock`, then one product a line. Each
 * line is checked with `check` (the same zod schema PUT /products uses) and either kept or refused
 * with its line number and reason, so one bad line does not cost the rest. Quoted fields ("Mug, large")
 * may hold commas and doubled quotes.
 */
export function parseProductCsv(
  text: string,
  check: (line: Omit<CsvProduct, 'line'>) => string | undefined,
):
  | { ok: true; products: CsvProduct[]; refused: { line: number; reason: string }[] }
  | { ok: false; error: string } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== PRODUCT_CSV_HEADER)
    return { ok: false, error: `the first line must be ${PRODUCT_CSV_HEADER}` };
  const products: CsvProduct[] = [];
  const refused: { line: number; reason: string }[] = [];
  const seen = new Set<string>();
  lines.slice(1).forEach((raw, i) => {
    const line = i + 2;
    if (raw.trim() === '') return;
    const fields = csvFields(raw);
    if (!fields || fields.length !== 4) return void refused.push({ line, reason: 'expected 4 fields' });
    const [sku, name, price, stock] = fields as [string, string, string, string];
    const product = { sku, name, priceCents: Number(price), stock: Number(stock) };
    if (price.trim() === '' || stock.trim() === '')
      return void refused.push({ line, reason: 'priceCents and stock are required' });
    const problem = check(product);
    if (problem) return void refused.push({ line, reason: problem });
    if (seen.has(sku)) return void refused.push({ line, reason: `sku ${sku} is already on an earlier line` });
    seen.add(sku);
    products.push({ line, ...product });
  });
  return { ok: true, products, refused };
}

/** One CSV line's fields (RFC 4180 quoting), or undefined for a quote left open. */
function csvFields(line: string): string[] | undefined {
  const fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      fields.push(field);
      field = '';
    } else field += c;
  }
  if (quoted) return undefined;
  fields.push(field);
  return fields;
}

/**
 * Orders this process accepted (202) and has not seen decided, for the status resource a client polls
 * after a 202. Kept for `ttlMs` and at most `max` at once, so a flood of orders cannot grow it without
 * end. One process's view: behind a load balancer with several replicas, the status call must reach
 * the replica that took the order, or the order must be stored when accepted.
 */
export class PendingOrders {
  private readonly accepted = new Map<string, number>();

  constructor(
    private readonly ttlMs = 10 * 60_000,
    private readonly max = 10_000,
    private readonly now: () => number = Date.now,
  ) {}

  add(id: string): void {
    this.accepted.delete(id);
    this.accepted.set(id, this.now());
    // A Map keeps insertion order, so the oldest entries are dropped first.
    while (this.accepted.size > this.max) this.accepted.delete(this.accepted.keys().next().value!);
  }

  has(id: string): boolean {
    const at = this.accepted.get(id);
    if (at === undefined) return false;
    if (this.now() - at > this.ttlMs) {
      this.accepted.delete(id);
      return false;
    }
    return true;
  }

  done(id: string): void {
    this.accepted.delete(id);
  }

  get size(): number {
    return this.accepted.size;
  }
}

/**
 * The route a path belongs to, with ids and skus replaced, for metric labels: one series per route,
 * not one per order (an unbounded label would grow Prometheus without end). Paths the service does not
 * serve all count as "other".
 */
export function routeOf(path: string): string {
  const bare = path.split('?')[0] ?? '';
  const uuid = '[0-9a-fA-F-]{36}';
  const routes: [RegExp, string][] = [
    [/^\/orders$/, '/orders'],
    [new RegExp(`^/orders/${uuid}$`), '/orders/:id'],
    [new RegExp(`^/orders/${uuid}/status$`), '/orders/:id/status'],
    [new RegExp(`^/orders/${uuid}/events$`), '/orders/:id/events'],
    [new RegExp(`^/customers/${uuid}/orders$`), '/customers/:id/orders'],
    [/^\/products\/import$/, '/products/import'],
    [/^\/products\/[A-Za-z0-9._-]{1,64}$/, '/products/:sku'],
    [/^\/webhooks$/, '/webhooks'],
    [new RegExp(`^/webhooks/${uuid}$`), '/webhooks/:id'],
    [/^\/(openapi\.json|health|livez|readyz)$/, bare],
  ];
  return routes.find(([pattern]) => pattern.test(bare))?.[1] ?? 'other';
}
