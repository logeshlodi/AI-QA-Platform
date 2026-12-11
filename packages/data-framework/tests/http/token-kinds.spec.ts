import type { APIResponse } from '@playwright/test';
import { claimsOf, clientToken, clientTokens, CLIENTS } from '../../src/auth';
import { expect, freshProducts, test } from '../../src/fixtures';

// Every kind of token Keycloak hands out, against the one kind the API takes. auth.spec.ts covers
// access tokens that are wrong (expired, altered, another audience); this covers the other tokens a
// client holds: its refresh token, the access token it gets by refreshing, and a token sent the right
// way but in the wrong place. The unit tests (apps/order-service/tests/auth.test.ts) add ID tokens,
// tokens that never expire and opaque tokens, which this realm does not issue to service clients.

const product = { name: 'Token kinds lamp', priceCents: 1200, stock: 2 };

function expectInvalidToken(response: APIResponse) {
  expect(response.status()).toBe(401);
  expect(response.headers()['www-authenticate']).toContain('error="invalid_token"');
}

test.describe(
  'Product API and the kinds of token Keycloak issues',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    test.beforeEach(({ authEnabled }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
    });

    test.afterEach(async ({ db, seed }) => {
      await db.query('DELETE FROM products WHERE sku = ANY($1)', [freshProducts(seed, 1).map((p) => p.sku)]);
    });

    test('a refresh token is refused, and the access token it is refreshed into is accepted', async ({
      service,
      seed,
    }) => {
      const [p] = freshProducts(seed, 1);
      const tokens = await clientTokens(CLIENTS.refreshing);
      expect(tokens.token_type).toBe('Bearer');
      expect(tokens.refresh_token, 'the realm gives this client a refresh token').toBeTruthy();
      expect(claimsOf(tokens.access_token).typ).toBe('Bearer');
      expect(claimsOf(tokens.refresh_token!).typ).toBe('Refresh');

      expectInvalidToken(
        await service.put(`/products/${p!.sku}`, {
          headers: { authorization: `Bearer ${tokens.refresh_token}` },
          data: product,
        }),
      );

      const refreshed = await clientTokens(CLIENTS.refreshing, {
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token!,
      });
      expect(refreshed.access_token).not.toBe(tokens.access_token);
      const created = await service.put(`/products/${p!.sku}`, {
        headers: { authorization: `Bearer ${refreshed.access_token}` },
        data: product,
      });
      expect(created.status()).toBe(201);
    });

    test('the scheme name may be in any case, as HTTP allows', async ({ service, seed }) => {
      const [p] = freshProducts(seed, 1);
      const token = await clientToken(CLIENTS.catalogAdmin);
      const created = await service.put(`/products/${p!.sku}`, {
        headers: { authorization: `bearer ${token}` },
        data: product,
      });
      expect(created.status()).toBe(201);
    });

    test('a good access token in a cookie is not a credential: only the Authorization header is read', async ({
      service,
      seed,
    }) => {
      const [p] = freshProducts(seed, 1);
      const token = await clientToken(CLIENTS.catalogAdmin);
      const response = await service.put(`/products/${p!.sku}`, {
        headers: { cookie: `access_token=${token}` },
        data: product,
      });
      expect(response.status()).toBe(401);
      // No credentials at all, so a bare challenge without an error code (RFC 6750 section 3.1).
      expect(response.headers()['www-authenticate']).toBe('Bearer realm="order-service"');
    });
  },
);
