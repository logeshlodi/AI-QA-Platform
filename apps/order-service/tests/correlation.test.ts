// Unit tests for correlation ids: a caller's safe request id is kept, an unsafe or missing one
// replaced.
import { describe, expect, it } from 'vitest';
import {
  currentRequestId,
  requestIdFrom,
  requestIdHeader,
  traceIdFrom,
  withRequestContext,
} from '../src/correlation';

describe('order service: correlation ids', () => {
  it("keeps a caller's safe request id and replaces an unsafe or missing one", () => {
    expect(requestIdFrom('aiqa-3f2a9c1d')).toBe('aiqa-3f2a9c1d');
    expect(requestIdFrom(['first', 'second'])).toBe('first');
    for (const bad of [undefined, '', 'has space', 'line\nbreak', 'x'.repeat(129)])
      expect(requestIdFrom(bad)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reads the trace id from a W3C traceparent, and nothing from a malformed or all-zero one', () => {
    const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
    expect(traceIdFrom(`00-${traceId}-00f067aa0ba902b7-01`)).toBe(traceId);
    expect(traceIdFrom(`00-${'0'.repeat(32)}-00f067aa0ba902b7-01`)).toBeUndefined();
    expect(traceIdFrom('not-a-traceparent')).toBeUndefined();
    expect(traceIdFrom(undefined)).toBeUndefined();
  });

  it('makes the request id available to everything inside the request, and only there', async () => {
    expect(currentRequestId()).toBeUndefined();
    await withRequestContext({ requestId: 'req-1' }, async () => {
      await Promise.resolve();
      expect(currentRequestId()).toBe('req-1');
      expect(requestIdHeader()).toEqual({ 'x-request-id': 'req-1' });
    });
    expect(requestIdHeader()).toEqual({});
  });
});
