import { createHash, randomUUID } from 'node:crypto';
import type { APIResponse } from '@playwright/test';
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import { claimsOf } from '../../src/auth';
import { expect, freshProducts, test } from '../../src/fixtures';
import { stack } from '../../src/stack';
import { clientSecret } from '../../src/token-manager';

// The token matrix's DPoP row (RFC 9449): an access token bound to the client's own key pair. The
// client proves it holds the key on every call with a short signed proof naming the method, the URL
// and the token. Keycloak binds the token (cnf.jkt) when the token request carries a proof, and the
// realm's catalog-admin-dpop client asks for nothing else; the order service checks every proof
// (apps/order-service/src/auth.ts). A stolen token, or a proof used twice, is refused.

const CLIENT = 'catalog-admin-dpop';
const product = { name: 'DPoP lamp', priceCents: 1500, stock: 3 };

interface KeyPair {
  privateKey: CryptoKey;
  jwk: JWK;
}

async function keyPair(): Promise<KeyPair> {
  const pair = await generateKeyPair('ES256');
  return { privateKey: pair.privateKey, jwk: await exportJWK(pair.publicKey) };
}

/** A DPoP proof for one request (RFC 9449 section 4.2), with the token's hash when there is one. */
function proof(key: KeyPair, method: string, url: string, accessToken?: string): Promise<string> {
  return new SignJWT({
    htm: method,
    htu: url,
    jti: randomUUID(),
    ...(accessToken ? { ath: createHash('sha256').update(accessToken).digest('base64url') } : {}),
  })
    .setProtectedHeader({ alg: 'ES256', typ: 'dpop+jwt', jwk: key.jwk })
    .setIssuedAt()
    .sign(key.privateKey);
}

/** Keycloak's token endpoint, client credentials, with a DPoP proof when a key is given. */
async function tokenRequest(key?: KeyPair): Promise<Response> {
  return fetch(stack.tokenUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(key ? { dpop: await proof(key, 'POST', stack.tokenUrl) } : {}),
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: CLIENT,
      client_secret: clientSecret(CLIENT),
    }),
  });
}

async function boundToken(key: KeyPair): Promise<string> {
  const response = await tokenRequest(key);
  expect(response.status, await response.clone().text()).toBe(200);
  return ((await response.json()) as { access_token: string }).access_token;
}

async function expectRefused(response: APIResponse, description: string) {
  expect(response.status()).toBe(401);
  expect(response.headers()['www-authenticate']).toBe(
    `DPoP realm="order-service", algs="ES256 ES384 RS256 PS256 EdDSA", error="invalid_dpop_proof", error_description="${description}"`,
  );
  expect(await response.json()).toEqual({ error: description });
}

test.describe(
  'DPoP: tokens bound to the client key',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    test.beforeEach(({ authEnabled }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
    });
    test.afterEach(async ({ db, seed }) => {
      await db.query('DELETE FROM products WHERE sku = ANY($1)', [freshProducts(seed, 1).map((p) => p.sku)]);
    });

    test('Keycloak refuses this client a token without a proof, and binds the one it gets to the key', async () => {
      const refused = await tokenRequest();
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({
        error: 'invalid_request',
        error_description: 'DPoP proof is missing',
      });

      const response = await tokenRequest(await keyPair());
      expect(response.status).toBe(200);
      const tokens = (await response.json()) as { access_token: string; token_type: string };
      expect(tokens.token_type).toBe('DPoP');
      expect(claimsOf(tokens.access_token).cnf).toMatchObject({ jkt: expect.stringMatching(/^[\w-]{43}$/) });
    });

    test('a bound token with a fresh proof from its key creates a product', async ({ service, seed }) => {
      const key = await keyPair();
      const token = await boundToken(key);
      const [p] = freshProducts(seed, 1);
      const path = `/products/${p!.sku}`;
      const response = await service.put(path, {
        headers: {
          authorization: `DPoP ${token}`,
          dpop: await proof(key, 'PUT', `${stack.serviceUrl}${path}`, token),
        },
        data: product,
      });
      expect(response.status()).toBe(201);
    });

    test('the same token sent as a plain bearer token is refused: a stolen copy is worth nothing', async ({
      service,
      seed,
    }) => {
      const token = await boundToken(await keyPair());
      const [p] = freshProducts(seed, 1);
      const response = await service.put(`/products/${p!.sku}`, {
        headers: { authorization: `Bearer ${token}` },
        data: product,
      });
      expect(response.status()).toBe(401);
      expect(await response.json()).toEqual({
        error: 'a DPoP-bound token must be sent with the DPoP scheme and a proof',
      });
    });

    test('a proof made with another key, for another URL, or sent twice is refused', async ({
      service,
      seed,
    }) => {
      const key = await keyPair();
      const token = await boundToken(key);
      const [p] = freshProducts(seed, 1);
      const path = `/products/${p!.sku}`;
      const url = `${stack.serviceUrl}${path}`;
      const put = (dpop: string) =>
        service.put(path, { headers: { authorization: `DPoP ${token}`, dpop }, data: product });

      await expectRefused(
        await put(await proof(await keyPair(), 'PUT', url, token)),
        'the DPoP proof is signed with another key than the token is bound to',
      );
      await expectRefused(
        await put(await proof(key, 'PUT', `${stack.serviceUrl}/products/OTHER`, token)),
        'the DPoP proof is for another URL',
      );
      const once = await proof(key, 'PUT', url, token);
      expect((await put(once)).status()).toBe(201);
      await expectRefused(await put(once), 'the DPoP proof was already used');
    });

    test('a call with the token but no proof is refused, in the DPoP scheme', async ({ service, seed }) => {
      const token = await boundToken(await keyPair());
      const [p] = freshProducts(seed, 1);
      await expectRefused(
        await service.put(`/products/${p!.sku}`, {
          headers: { authorization: `DPoP ${token}` },
          data: product,
        }),
        'a DPoP proof is required with a DPoP-bound token',
      );
    });
  },
);
