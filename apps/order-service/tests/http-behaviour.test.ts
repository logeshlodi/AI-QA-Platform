// Unit tests for the service's HTTP behaviour, such as strong ETags for response bodies.
import { describe, expect, it } from 'vitest';
import {
  clientIdFrom,
  etagOf,
  matchesIfNoneMatch,
  nextLink,
  RateLimiter,
  resolveVersion,
  sseEvent,
} from '../src/http-behaviour';
import { problem, problemDetails, wantsProblem } from '../src/problem';

describe('order service: HTTP behaviour', () => {
  it('gives the same body the same strong ETag, and a changed body a new one', () => {
    const tag = etagOf('{"status":"confirmed"}');
    expect(tag).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
    expect(etagOf('{"status":"confirmed"}')).toBe(tag);
    expect(etagOf('{"status":"rejected"}')).not.toBe(tag);
  });

  it('matches If-None-Match on the tag, a list holding it, a weak form of it, or *', () => {
    const tag = etagOf('body');
    expect(matchesIfNoneMatch(tag, tag)).toBe(true);
    expect(matchesIfNoneMatch(`"other", ${tag}`, tag)).toBe(true);
    expect(matchesIfNoneMatch(`W/${tag}`, tag)).toBe(true);
    expect(matchesIfNoneMatch('*', tag)).toBe(true);
    expect(matchesIfNoneMatch('"other"', tag)).toBe(false);
    expect(matchesIfNoneMatch(undefined, tag)).toBe(false);
  });

  it('allows a client its quota in a window, then refuses with the seconds until the next one', () => {
    const limiter = new RateLimiter(2, 60_000);
    const at = 1_000_000;
    expect(limiter.take('a', at)).toEqual({ allowed: true, remaining: 1, resetSeconds: 60 });
    expect(limiter.take('a', at + 1_000)).toEqual({ allowed: true, remaining: 0, resetSeconds: 59 });
    expect(limiter.take('a', at + 30_500)).toEqual({ allowed: false, remaining: 0, resetSeconds: 30 });
    // Another client has its own quota, and the first gets a fresh one once the window has passed.
    expect(limiter.take('b', at + 30_500).allowed).toBe(true);
    expect(limiter.take('a', at + 60_000)).toEqual({ allowed: true, remaining: 1, resetSeconds: 60 });
    expect(limiter.headers({ allowed: false, remaining: 0, resetSeconds: 30 })).toEqual({
      'ratelimit-limit': '2',
      'ratelimit-remaining': '0',
      'ratelimit-reset': '30',
    });
  });

  it('counts only a client id that is safe to keep and log', () => {
    expect(clientIdFrom('load-test.k6:1')).toBe('load-test.k6:1');
    expect(clientIdFrom(['first', 'second'])).toBe('first');
    for (const bad of [undefined, '', 'has space', 'x'.repeat(65), 'line\nbreak'])
      expect(clientIdFrom(bad)).toBeUndefined();
  });

  it('links to the next page only when there is one', () => {
    expect(nextLink('/customers/c/orders', { limit: '2', after: 'abc' })).toBe(
      '</customers/c/orders?limit=2&after=abc>; rel="next"',
    );
    expect(nextLink('/customers/c/orders', { limit: '2', after: undefined })).toBeUndefined();
  });

  it('writes a Server-Sent Event with its name, id and data, ended by a blank line', () => {
    expect(sseEvent('status', { status: 'pending' }, '1')).toBe(
      'id: 1\nevent: status\ndata: {"status":"pending"}\n\n',
    );
    expect(sseEvent('timeout', 30)).toBe('event: timeout\ndata: 30\n\n');
  });

  it('serves v1 from the bare path, the /v1 prefix or the api-version header, and refuses others', () => {
    expect(resolveVersion('/orders/x', undefined)).toEqual({ ok: true, path: '/orders/x', version: '1' });
    expect(resolveVersion('/v1/orders/x', undefined)).toEqual({ ok: true, path: '/orders/x', version: '1' });
    expect(resolveVersion('/v1', undefined)).toEqual({ ok: true, path: '/', version: '1' });
    expect(resolveVersion('/orders/x', '1')).toEqual({ ok: true, path: '/orders/x', version: '1' });
    expect(resolveVersion('/v2/orders/x', undefined)).toMatchObject({ ok: false, error: /version 2/ });
    expect(resolveVersion('/orders/x', '3')).toMatchObject({ ok: false, error: /version 3/ });
    expect(resolveVersion('/v1/orders/x', '2')).toMatchObject({ ok: false, error: /v1 .* 2/ });
    // A path that only starts with "v" and digits is not a version prefix.
    expect(resolveVersion('/v1orders', undefined)).toEqual({ ok: true, path: '/v1orders', version: '1' });
  });
});

describe('order service: problem details (RFC 9457)', () => {
  it('names the status, explains it, and keeps the error member older clients read', () => {
    const p = problem(404, 'order not found', '/orders/x');
    expect(problemDetails.parse(p)).toEqual({
      type: expect.stringMatching(/#not-found$/),
      title: 'Not Found',
      status: 404,
      detail: 'order not found',
      instance: '/orders/x',
      error: 'order not found',
    });
    expect(problem(429, 'slow down').type).toMatch(/#too-many-requests$/);
  });

  it('is sent only to a caller whose Accept header asks for it', () => {
    expect(wantsProblem('application/problem+json')).toBe(true);
    expect(wantsProblem('application/json, application/problem+json;q=0.9')).toBe(true);
    expect(wantsProblem('application/json')).toBe(false);
    expect(wantsProblem('*/*')).toBe(false);
    expect(wantsProblem(undefined)).toBe(false);
  });
});
