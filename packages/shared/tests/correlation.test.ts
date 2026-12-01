import { describe, expect, it } from 'vitest';
import { correlated, newCorrelation, pathOf, testCorrelation, type ApiCallLog } from '../src/correlation';

/** A stand-in for APIRequestContext that records what it was asked to send. */
function fakeRequest(status = 200) {
  const sent: { method: string; url: string; headers: Record<string, string> }[] = [];
  const call =
    (method: string) =>
    async (url: string, options: { headers?: Record<string, string> } = {}) => {
      sent.push({ method, url, headers: options.headers ?? {} });
      if (url.includes('down')) throw new Error('connect ECONNREFUSED 127.0.0.1:8080\ncall log');
      return { status: () => status };
    };
  return {
    sent,
    request: { get: call('get'), post: call('post'), fetch: call('fetch'), storageState: () => 'kept' },
  };
}

describe('correlation ids on the tests’ API calls', () => {
  it('sends one request id and one trace id per test, with a new span on every call', async () => {
    const { sent, request } = fakeRequest();
    const c = newCorrelation();
    const logs: ApiCallLog[] = [];
    const wrapped = correlated(request, c, (l) => logs.push(l));
    await wrapped.get('https://api.example.test/booking?firstname=Ann');
    await wrapped.post('/orders');
    expect(sent.map((s) => s.headers['x-request-id'])).toEqual([c.requestId, c.requestId]);
    const [a, b] = sent.map((s) => s.headers.traceparent!);
    expect(a).toMatch(new RegExp(`^00-${c.traceId}-[0-9a-f]{16}-01$`));
    expect(a).not.toBe(b);
    expect(logs.map((l) => `${l.method} ${l.path} ${l.status}`)).toEqual([
      'GET /booking 200',
      'POST /orders 200',
    ]);
    expect(JSON.stringify(logs)).not.toContain('Ann');
  });

  it("lets a caller's own headers win, passes other members through, and logs a failed call", async () => {
    const { sent, request } = fakeRequest();
    const logs: ApiCallLog[] = [];
    const wrapped = correlated(request, newCorrelation(), (l) => logs.push(l));
    await wrapped.get('/x', { headers: { 'x-request-id': 'mine' } } as never);
    expect(sent[0]!.headers['x-request-id']).toBe('mine');
    expect(wrapped.storageState()).toBe('kept');
    await expect(wrapped.get('http://down/health')).rejects.toThrow('ECONNREFUSED');
    expect(logs[1]).toMatchObject({ status: 0, error: 'connect ECONNREFUSED 127.0.0.1:8080' });
  });

  it('records the request id on the test and attaches the calls when the test ends', async () => {
    const attached: Record<string, string> = {};
    const info = {
      annotations: [] as { type: string; description?: string }[],
      attach: async (n: string, o: { body: string }) => void (attached[n] = o.body),
    };
    const t = testCorrelation(info);
    t.record({
      at: '',
      method: 'GET',
      path: '/',
      status: 200,
      ms: 1,
      requestId: t.correlation.requestId,
      traceId: t.correlation.traceId,
      spanId: 'a',
    });
    await t.done();
    expect(info.annotations[0]).toEqual({ type: 'request-id', description: t.correlation.requestId });
    expect(JSON.parse(attached['correlation.json']!)).toMatchObject({
      requestId: t.correlation.requestId,
      calls: 1,
    });
    expect(attached['api-calls.jsonl']!.trim().split('\n')).toHaveLength(1);
    expect(pathOf('/a/b?c=d')).toBe('/a/b');
  });
});
