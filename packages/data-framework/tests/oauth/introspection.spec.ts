import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';
import { clientTokens, CLIENTS } from '../../src/auth';
import { expect, freshProducts, test } from '../../src/fixtures';
import { CATALOG_EDITOR, CLI, clientBasic, oidcUrl, postForm, signInWithPkce } from '../../src/oauth';
import { clientSecret } from '../../src/token-manager';

// Token introspection (RFC 7662) and revocation (RFC 7009): the authorization server's word on
// whether a token is still good. A resource server that only checks a JWT's signature and expiry
// (as the order service does) cannot know a token was revoked; the last test pins that down, so the
// choice (short-lived access tokens, five minutes in this realm) stays a known, tested one.
//
// The tokens are a person's (the code flow), not a client's: Keycloak 26 keeps no session for the
// client credentials grant, so introspection calls those inactive even while they are valid.
// Any confidential client may introspect; the exchanger does it here.

const introspection = z.object({
  active: z.boolean(),
  client_id: z.string().optional(),
  token_type: z.string().optional(),
  exp: z.number().optional(),
  aud: z.union([z.string(), z.array(z.string())]).optional(),
});

test.describe(
  'OAuth 2.0: introspection and revocation',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    let request: APIRequestContext;
    test.beforeEach(async ({ authEnabled, playwright }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
      request = await playwright.request.newContext();
    });
    test.afterEach(async ({ db, seed }) => {
      await request.dispose();
      await db.query('DELETE FROM products WHERE sku = ANY($1)', [freshProducts(seed, 1).map((p) => p.sku)]);
    });

    const introspect = (token: string, auth = clientBasic('exchanger', clientSecret('exchanger'))) =>
      request.post(oidcUrl('token/introspect'), { headers: { authorization: auth }, form: { token } });
    // A token is revoked by the client it was issued to; cli-pkce is public, so it names itself.
    const revokeAccess = (token: string) =>
      postForm(request, 'revoke', { client_id: CLI.clientId, token, token_type_hint: 'access_token' });
    const personToken = async () => (await signInWithPkce(request, CATALOG_EDITOR)).access_token;

    test('a live token is active, and says whose it is and until when', async () => {
      const response = await introspect(await personToken());
      expect(response.status()).toBe(200);
      const answer = introspection.parse(await response.json());
      expect(answer).toMatchObject({ active: true, client_id: CLI.clientId, token_type: 'Bearer' });
      expect(answer.exp! * 1000).toBeGreaterThan(Date.now());
    });

    test('something that is not a token is simply inactive, with nothing else said', async () => {
      const response = await introspect('not-a-token');
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ active: false });
    });

    test('a client that does not authenticate may not introspect: 401', async () => {
      const response = await introspect(await personToken(), clientBasic('exchanger', 'wrong-secret'));
      expect(response.status()).toBe(401);
      expect((await response.json()).error).toBe('invalid_client');
    });

    test('a revoked access token is inactive at once', async () => {
      const access_token = await personToken();
      const revoked = await revokeAccess(access_token);
      expect(revoked.status()).toBe(200);
      expect(introspection.parse(await (await introspect(access_token)).json()).active).toBe(false);
    });

    test('a revoked refresh token can no longer be refreshed: 400 invalid_grant', async () => {
      const tokens = await clientTokens(CLIENTS.refreshing);
      const secret = clientSecret(CLIENTS.refreshing);
      const revoked = await request.post(oidcUrl('revoke'), {
        headers: { authorization: clientBasic(CLIENTS.refreshing, secret) },
        form: { token: tokens.refresh_token!, token_type_hint: 'refresh_token' },
      });
      expect(revoked.status()).toBe(200);
      const refused = await postForm(request, 'token', {
        grant_type: 'refresh_token',
        client_id: CLIENTS.refreshing,
        client_secret: secret,
        refresh_token: tokens.refresh_token!,
      });
      expect(refused.status()).toBe(400);
      expect((await refused.json()).error).toBe('invalid_grant');
    });

    // Known and accepted: the order service checks signature, issuer, audience and expiry itself and
    // does not ask Keycloak about each call, so a revoked access token works until it expires. The
    // realm keeps access tokens to five minutes to bound that window.
    test('the order service, which does not introspect, accepts a revoked access token until it expires', async ({
      service,
      seed,
    }) => {
      const access_token = await personToken();
      expect((await revokeAccess(access_token)).status()).toBe(200);
      expect(introspection.parse(await (await introspect(access_token)).json()).active).toBe(false);
      const [p] = freshProducts(seed, 1);
      const written = await service.put(`/products/${p!.sku}`, {
        data: { name: 'Revoked-token lamp', priceCents: 700, stock: 1 },
        headers: { authorization: `Bearer ${access_token}` },
      });
      expect(written.status()).toBe(201);
    });
  },
);
