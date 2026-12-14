import { generateKeyPair, SignJWT } from 'jose';
import type { APIResponse } from '@playwright/test';
import { claimsOf, clientToken, CLIENTS } from '../../src/auth';
import { expect, freshProducts, test } from '../../src/fixtures';

// Bearer JWTs signed the wrong way, against the order service: a symmetric algorithm (HS256, which an
// attacker can sign with any secret they guess, or with the public key read as one), an algorithm the
// realm does not use (ES256), a key id the realm never published, and Keycloak's own key id on a
// signature made with another key. Every token carries the right claims, copied from a real one, so
// the only thing wrong is how it was signed; each refusal names that.

test.describe(
  'Bearer JWT: algorithms and keys',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    test.beforeEach(({ authEnabled }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
    });
    test.afterEach(async ({ db, seed }) => {
      await db.query('DELETE FROM products WHERE sku = ANY($1)', [freshProducts(seed, 1).map((p) => p.sku)]);
    });

    /** A real token's header and claims, to copy onto forgeries. */
    async function genuine() {
      const token = await clientToken(CLIENTS.catalogAdmin);
      const header = JSON.parse(Buffer.from(token.split('.')[0]!, 'base64url').toString()) as {
        kid: string;
        alg: string;
      };
      return { token, header, claims: claimsOf(token) };
    }

    async function expectRefused(response: APIResponse, description: string) {
      expect(response.status()).toBe(401);
      expect(response.headers()['www-authenticate']).toBe(
        `Bearer realm="order-service", error="invalid_token", error_description="${description}"`,
      );
      expect(await response.json()).toEqual({ error: description });
    }

    const write = (service: import('@playwright/test').APIRequestContext, sku: string, token: string) =>
      service.put(`/products/${sku}`, {
        data: { name: 'Forged-key lamp', priceCents: 500, stock: 1 },
        headers: { authorization: `Bearer ${token}` },
      });

    test('HS256, signed with a guessed secret: the algorithm is refused before any key is looked at', async ({
      service,
      seed,
    }) => {
      const { header, claims } = await genuine();
      const forged = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'HS256', kid: header.kid, typ: 'JWT' })
        .sign(new TextEncoder().encode('a guessed shared secret'));
      await expectRefused(
        await write(service, freshProducts(seed, 1)[0]!.sku, forged),
        'the token algorithm is not accepted',
      );
    });

    test('ES256 with a key of its own: an algorithm the realm does not sign with is refused', async ({
      service,
      seed,
    }) => {
      const { header, claims } = await genuine();
      const { privateKey } = await generateKeyPair('ES256');
      const forged = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'ES256', kid: header.kid, typ: 'JWT' })
        .sign(privateKey);
      await expectRefused(
        await write(service, freshProducts(seed, 1)[0]!.sku, forged),
        'the token algorithm is not accepted',
      );
    });

    test('RS256 under a key id the realm never published: not a trusted key', async ({ service, seed }) => {
      const { claims } = await genuine();
      const { privateKey } = await generateKeyPair('RS256');
      const forged = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'kid-nobody-published', typ: 'JWT' })
        .sign(privateKey);
      await expectRefused(
        await write(service, freshProducts(seed, 1)[0]!.sku, forged),
        'the token was not signed by a trusted key',
      );
    });

    test('RS256 under the realm’s own key id, signed with another key: the signature does not match', async ({
      service,
      seed,
    }) => {
      const { header, claims } = await genuine();
      const { privateKey } = await generateKeyPair('RS256');
      const forged = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: header.kid, typ: 'JWT' })
        .sign(privateKey);
      await expectRefused(
        await write(service, freshProducts(seed, 1)[0]!.sku, forged),
        'the token signature is invalid',
      );
    });

    test('the genuine token the forgeries were copied from is accepted', async ({ service, seed }) => {
      const { token } = await genuine();
      expect((await write(service, freshProducts(seed, 1)[0]!.sku, token)).status()).toBe(201);
    });
  },
);
