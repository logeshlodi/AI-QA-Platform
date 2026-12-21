import type { APIResponse } from '@playwright/test';
import { expect, freshProducts, test } from '../../src/fixtures';
import { newNonce, signedHeaders } from '../../src/partner';

// The token matrix, part 2: signed requests. A partner sets stock with PUT /partner/stock/{sku},
// signed with HMAC-SHA256 the way AWS Signature Version 4 signs (src/partner.ts builds the client
// side from that construction). What is signed cannot be changed, a request cannot be sent twice,
// and an old one is refused.

const CHALLENGE = 'AIQA-HMAC-SHA256 realm="partner"';

async function expectRefused(response: APIResponse, error: string) {
  expect(response.status()).toBe(401);
  expect(response.headers()['www-authenticate']).toBe(CHALLENGE);
  expect(await response.json()).toEqual({ error });
}

test.describe(
  'Partner signed requests',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    test('a signed request sets the stock, and the change is there to read', async ({
      service,
      stockProducts,
      seed,
      db,
    }) => {
      const [product] = await stockProducts(freshProducts(seed, 1, { stock: 1 }));
      const path = `/partner/stock/${product!.sku}`;
      const body = JSON.stringify({ stock: 42 });
      const response = await service.put(path, {
        headers: signedHeaders({ method: 'PUT', path, body }),
        data: body,
      });
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ sku: product!.sku, stock: 42 });
      const { rows } = await db.query<{ stock: number }>('SELECT stock FROM products WHERE sku = $1', [
        product!.sku,
      ]);
      expect(rows[0]?.stock).toBe(42);
    });

    test('the same request sent again is a replay: refused, and the stock is not set twice', async ({
      service,
      stockProducts,
      seed,
    }) => {
      const [product] = await stockProducts(freshProducts(seed, 1));
      const path = `/partner/stock/${product!.sku}`;
      const body = JSON.stringify({ stock: 5 });
      const headers = signedHeaders({ method: 'PUT', path, body });
      expect((await service.put(path, { headers, data: body })).status()).toBe(200);
      await expectRefused(await service.put(path, { headers, data: body }), 'this nonce was already used');
    });

    test('a body changed after signing no longer matches the signature', async ({
      service,
      stockProducts,
      seed,
    }) => {
      const [product] = await stockProducts(freshProducts(seed, 1, { stock: 2 }));
      const path = `/partner/stock/${product!.sku}`;
      const headers = signedHeaders({ method: 'PUT', path, body: JSON.stringify({ stock: 3 }) });
      await expectRefused(
        await service.put(path, { headers, data: JSON.stringify({ stock: 3000 }) }),
        'the signature does not match',
      );
    });

    test('signed for one product, sent to another: the path is signed too', async ({
      service,
      stockProducts,
      seed,
    }) => {
      const [first, second] = await stockProducts(freshProducts(seed, 2));
      const body = JSON.stringify({ stock: 9 });
      const headers = signedHeaders({ method: 'PUT', path: `/partner/stock/${first!.sku}`, body });
      await expectRefused(
        await service.put(`/partner/stock/${second!.sku}`, { headers, data: body }),
        'the signature does not match',
      );
    });

    test('a request dated six minutes ago, or six minutes ahead, is refused', async ({
      service,
      stockProducts,
      seed,
    }) => {
      const [product] = await stockProducts(freshProducts(seed, 1));
      const path = `/partner/stock/${product!.sku}`;
      const body = JSON.stringify({ stock: 1 });
      for (const offset of [-360_000, 360_000]) {
        const at = new Date(Date.now() + offset);
        await expectRefused(
          await service.put(path, { headers: signedHeaders({ method: 'PUT', path, body, at }), data: body }),
          "x-aiqa-date is more than 300 seconds from the server's clock",
        );
      }
    });

    test('a wrong secret, an unknown key id, or no signature at all is refused', async ({
      service,
      stockProducts,
      seed,
    }) => {
      const [product] = await stockProducts(freshProducts(seed, 1));
      const path = `/partner/stock/${product!.sku}`;
      const body = JSON.stringify({ stock: 1 });
      await expectRefused(
        await service.put(path, {
          headers: signedHeaders({ method: 'PUT', path, body, secret: 'test-only-guessed-secret' }),
          data: body,
        }),
        'the signature does not match',
      );
      await expectRefused(
        await service.put(path, {
          headers: signedHeaders({ method: 'PUT', path, body, keyId: 'partner-9' }),
          data: body,
        }),
        'unknown signing key',
      );
      await expectRefused(
        await service.put(path, { headers: { 'content-type': 'application/json' }, data: body }),
        'a signed request is required (AIQA-HMAC-SHA256)',
      );
    });

    test('a signature that leaves the nonce unsigned is refused, so a nonce cannot be swapped', async ({
      service,
      stockProducts,
      seed,
    }) => {
      const [product] = await stockProducts(freshProducts(seed, 1));
      const path = `/partner/stock/${product!.sku}`;
      const body = JSON.stringify({ stock: 1 });
      const headers = signedHeaders({
        method: 'PUT',
        path,
        body,
        nonce: newNonce(),
        signedHeaders: ['content-type', 'host', 'x-aiqa-date'],
      });
      await expectRefused(
        await service.put(path, { headers, data: body }),
        'SignedHeaders must include host, x-aiqa-date and x-aiqa-nonce',
      );
    });

    test('a well-signed request for a stock the service refuses is still a 400, after the signature', async ({
      service,
      stockProducts,
      seed,
    }) => {
      const [product] = await stockProducts(freshProducts(seed, 1));
      const path = `/partner/stock/${product!.sku}`;
      const body = JSON.stringify({ stock: -1 });
      const response = await service.put(path, {
        headers: signedHeaders({ method: 'PUT', path, body }),
        data: body,
      });
      expect(response.status()).toBe(400);
      expect(await response.json()).toEqual({ error: 'Too small: expected number to be >=0' });
    });
  },
);
