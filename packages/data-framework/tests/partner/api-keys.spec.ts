import type { APIResponse } from '@playwright/test';
import { clientToken, CLIENTS } from '../../src/auth';
import { expect, freshProducts, test } from '../../src/fixtures';
import { PARTNER } from '../../src/partner';

// The token matrix, part 2: API keys. A partner reads stock with a key in the X-API-Key header, the
// api_key query parameter or the api_key cookie (apps/order-service/src/partner.ts). Two keys work
// at once while a partner rotates; a retired key is refused with its date; each key has its own quota.

const CHALLENGE = 'ApiKey realm="partner", header="X-API-Key"';

async function expectRefused(response: APIResponse, status: number, error: string) {
  expect(response.status()).toBe(status);
  expect(await response.json()).toEqual({ error });
}

test.describe('Partner API keys', { tag: ['@auth', '@security', '@regression', '@team-orders'] }, () => {
  test('a key in the X-API-Key header reads the stock, with the key quota in the headers', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1, { stock: 7 }));
    const response = await service.get(`/partner/stock/${product!.sku}`, {
      headers: { 'x-api-key': PARTNER.keys.current },
    });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ sku: product!.sku, stock: 7 });
    expect(response.headers()['ratelimit-limit']).toBe('600');
    expect(response.headers()['cache-control']).toBe('no-store');
  });

  test('the same key works in the api_key query parameter and in the api_key cookie', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1, { stock: 3 }));
    const byQuery = await service.get(`/partner/stock/${product!.sku}?api_key=${PARTNER.keys.current}`);
    expect(await byQuery.json()).toEqual({ sku: product!.sku, stock: 3 });
    const byCookie = await service.get(`/partner/stock/${product!.sku}`, {
      headers: { cookie: `theme=dark; api_key=${PARTNER.keys.current}` },
    });
    expect(await byCookie.json()).toEqual({ sku: product!.sku, stock: 3 });
  });

  test('no key: 401 with the ApiKey challenge, naming the three places a key may go', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    const response = await service.get(`/partner/stock/${product!.sku}`);
    await expectRefused(
      response,
      401,
      'an API key is required: X-API-Key header, api_key query parameter or api_key cookie',
    );
    expect(response.headers()['www-authenticate']).toBe(CHALLENGE);
  });

  test('a key sent in two places is refused with 400, even when both are the same key', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    await expectRefused(
      await service.get(`/partner/stock/${product!.sku}?api_key=${PARTNER.keys.current}`, {
        headers: { 'x-api-key': PARTNER.keys.current },
      }),
      400,
      'send the API key in one place only',
    );
  });

  test('an unknown key, and a catalog-admin bearer token in its place, are refused', async ({
    service,
    stockProducts,
    seed,
    authEnabled,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    const unknown = await service.get(`/partner/stock/${product!.sku}`, {
      headers: { 'x-api-key': `${PARTNER.keys.current}-not` },
    });
    await expectRefused(unknown, 401, 'unknown API key');
    expect(unknown.headers()['www-authenticate']).toBe(CHALLENGE);
    if (!authEnabled) return; // the stack without Keycloak has no token to try
    await expectRefused(
      await service.get(`/partner/stock/${product!.sku}`, {
        headers: { authorization: `Bearer ${await clientToken(CLIENTS.catalogAdmin)}` },
      }),
      401,
      'an API key is required: X-API-Key header, api_key query parameter or api_key cookie',
    );
  });

  test('during a rotation both keys work; the retired key is refused with its date', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1, { stock: 4 }));
    for (const key of [PARTNER.keys.previous, PARTNER.keys.current]) {
      const response = await service.get(`/partner/stock/${product!.sku}`, { headers: { 'x-api-key': key } });
      expect(await response.json(), `key ${key}`).toEqual({ sku: product!.sku, stock: 4 });
    }
    await expectRefused(
      await service.get(`/partner/stock/${product!.sku}`, { headers: { 'x-api-key': PARTNER.keys.retired } }),
      401,
      'this API key was retired on 2026-01-01; use its replacement',
    );
  });

  test('each key has its own quota: past three a window, 429 with Retry-After, and other keys go on', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    const read = (key: string) =>
      service.get(`/partner/stock/${product!.sku}`, { headers: { 'x-api-key': key } });
    // A repeat of this test (CI runs a changed spec three times) may start inside the window an earlier
    // run used up: wait for a fresh one, which the first request of a window shows as 2 left of 3.
    await expect
      .poll(async () => (await read(PARTNER.keys.metered)).headers()['ratelimit-remaining'], {
        message: 'a fresh ten-second window for the metered key',
        intervals: [1_000],
        timeout: 15_000,
      })
      .toBe('2');
    expect((await read(PARTNER.keys.metered)).headers()['ratelimit-remaining']).toBe('1');
    expect((await read(PARTNER.keys.metered)).headers()['ratelimit-remaining']).toBe('0');

    const over = await read(PARTNER.keys.metered);
    await expectRefused(over, 429, 'API key metered has used its 3 requests for this window');
    expect(Number(over.headers()['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(over.headers()['retry-after'])).toBeLessThanOrEqual(10);
    expect((await read(PARTNER.keys.current)).status()).toBe(200);
  });
});
