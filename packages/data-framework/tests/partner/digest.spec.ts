import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expect, freshProducts, test } from '../../src/fixtures';
import { digestAuthorization, digestChallenge, unknownHa1 } from '../../src/partner';

// The token matrix, part 2: HTTP Digest (RFC 7616). An older partner system reads stock from
// /partner/legacy/stock/{sku}: the password never crosses the wire, only a SHA-256 over it, the
// server's nonce and the request. Basic is refused here, as it is where a token is needed.

/** Asks without credentials and returns the challenge's parameters. */
async function challenge(service: APIRequestContext, uri: string): Promise<Record<string, string>> {
  const response = await service.get(uri);
  expect(response.status()).toBe(401);
  return digestChallenge(response.headers()['www-authenticate']);
}

async function expectRefused(response: APIResponse, status: number, error: string) {
  expect(response.status()).toBe(status);
  expect(await response.json()).toEqual({ error });
}

test.describe('Partner HTTP Digest', { tag: ['@auth', '@security', '@regression', '@team-orders'] }, () => {
  test('the challenge offers SHA-256 with qop=auth, and the right answer reads the stock', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1, { stock: 11 }));
    const uri = `/partner/legacy/stock/${product!.sku}`;
    const first = await service.get(uri);
    await expectRefused(first, 401, 'digest credentials are required');
    const params = digestChallenge(first.headers()['www-authenticate']);
    expect(params).toMatchObject({ realm: 'aiqa-partner', qop: 'auth', algorithm: 'SHA-256' });
    expect(first.headers()['www-authenticate']).not.toContain('stale');

    const answered = await service.get(uri, {
      headers: { authorization: digestAuthorization({ challenge: params, method: 'GET', uri }) },
    });
    expect(answered.status()).toBe(200);
    expect(await answered.json()).toEqual({ sku: product!.sku, stock: 11 });
  });

  test('a wrong password and an unknown user get the same answer', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    const uri = `/partner/legacy/stock/${product!.sku}`;
    const params = await challenge(service, uri);
    for (const who of [{ ha1: unknownHa1() }, { user: 'nobody-here', ha1: unknownHa1() }]) {
      await expectRefused(
        await service.get(uri, {
          headers: { authorization: digestAuthorization({ challenge: params, method: 'GET', uri, ...who }) },
        }),
        401,
        'the digest response does not match',
      );
    }
  });

  test('the same nonce count sent twice is a replay; the next count is fine', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    const uri = `/partner/legacy/stock/${product!.sku}`;
    const params = await challenge(service, uri);
    const send = (nc: number) =>
      service.get(uri, {
        headers: { authorization: digestAuthorization({ challenge: params, method: 'GET', uri, nc }) },
      });
    expect((await send(1)).status()).toBe(200);
    await expectRefused(await send(1), 401, 'the nonce count was already used');
    expect((await send(2)).status()).toBe(200);
  });

  test('an answer made for another URI is a bad request, and MD5 is not accepted', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product, other] = await stockProducts(freshProducts(seed, 2));
    const uri = `/partner/legacy/stock/${product!.sku}`;
    const params = await challenge(service, uri);
    await expectRefused(
      await service.get(uri, {
        headers: {
          authorization: digestAuthorization({
            challenge: params,
            method: 'GET',
            uri: `/partner/legacy/stock/${other!.sku}`,
          }),
        },
      }),
      400,
      'the digest uri does not match the request',
    );
    await expectRefused(
      await service.get(uri, {
        headers: {
          authorization: digestAuthorization({ challenge: params, method: 'GET', uri, algorithm: 'MD5' }),
        },
      }),
      401,
      'only algorithm SHA-256 is accepted',
    );
  });

  test('a nonce the server never issued is refused; Basic credentials are not Digest', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    const uri = `/partner/legacy/stock/${product!.sku}`;
    const params = await challenge(service, uri);
    const [issued, unique] = params.nonce!.split('.');
    await expectRefused(
      await service.get(uri, {
        headers: {
          authorization: digestAuthorization({
            challenge: { ...params, nonce: `${issued}.${unique}.${'0'.repeat(32)}` },
            method: 'GET',
            uri,
          }),
        },
      }),
      401,
      'the nonce was not issued by this server',
    );
    const basic = Buffer.from('legacy-partner:test-only-password').toString('base64');
    await expectRefused(
      await service.get(uri, { headers: { authorization: `Basic ${basic}` } }),
      401,
      'digest credentials are required',
    );
  });
});
