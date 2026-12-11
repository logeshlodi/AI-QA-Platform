import { expect, test } from '../../src/fixtures';

// Versions, and the probes an orchestrator uses. Every route answers under /v1 and to an
// api-version header; a version the service does not have is refused rather than answered as if it
// were the current one. /livez says the process is alive; /readyz says it can take orders. Graceful
// shutdown (requests in flight finish, idle connections close, a stuck one is cut off) is checked in
// apps/order-service/tests/shutdown.test.ts, since stopping the shared service would break other specs.

test.describe('Order service versions and probes', { tag: ['@http', '@regression', '@team-orders'] }, () => {
  test('/v1 and the bare path are the same API, and every answer names its version', async ({ service }) => {
    const bare = await service.get('/openapi.json');
    const v1 = await service.get('/v1/openapi.json');
    expect(v1.status()).toBe(200);
    expect(await v1.json()).toEqual(await bare.json());
    for (const response of [bare, v1]) expect(response.headers()['api-version']).toBe('1');

    const id = crypto.randomUUID();
    const missing = await service.get(`/v1/orders/${id}`, { headers: { 'api-version': '1' } });
    expect(missing.status()).toBe(404);
    expect((await missing.json()).error).toBe('order not found');
  });

  test('a version the service does not have is refused with 400, by path or by header', async ({
    service,
  }) => {
    const byPath = await service.get('/v2/openapi.json');
    expect(byPath.status()).toBe(400);
    expect((await byPath.json()).error).toMatch(/version 2 is not supported; use 1/);

    const byHeader = await service.get('/openapi.json', { headers: { 'api-version': '2' } });
    expect(byHeader.status()).toBe(400);

    const disagreeing = await service.get('/v1/openapi.json', { headers: { 'api-version': '2' } });
    expect(disagreeing.status()).toBe(400);
  });

  test('/livez and /readyz answer for liveness and readiness', async ({ service }) => {
    const live = await service.get('/livez');
    expect(live.status()).toBe(200);
    expect(await live.json()).toEqual({ live: true });

    const ready = await service.get('/readyz');
    expect(ready.status()).toBe(200);
    expect(await ready.json()).toEqual({ ready: true });
  });
});
