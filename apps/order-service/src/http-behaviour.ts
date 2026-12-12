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
