import type { APIRequestContext } from '@playwright/test';
import { claimsOf } from '../../src/auth';
import { expect, freshProducts, test } from '../../src/fixtures';
import { clientSecret } from '../../src/token-manager';
import {
  authorizationUrl,
  CATALOG_EDITOR,
  CLI,
  oauthError,
  pkcePair,
  postForm,
  signInThroughForms,
  tokenResponse,
} from '../../src/oauth';

// The authorization code flow with PKCE (RFC 7636) at the API level: a command-line tool signs a person
// in through Keycloak and gets a token meant for the order service, then changes a product with it.
// cli-pkce is a public client (no secret: a tool on someone's laptop cannot keep one), so PKCE is what
// stops a stolen code being exchanged by anyone else. Each negative case asserts Keycloak's exact
// answer. Every flow gets its own cookie jar, so the tests run in parallel and in any order.

test.describe(
  'OAuth 2.0: authorization code with PKCE, at the API level',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    let browserless: APIRequestContext;
    test.beforeEach(async ({ authEnabled, playwright }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
      browserless = await playwright.request.newContext();
    });
    test.afterEach(async ({ db, seed }) => {
      await browserless.dispose();
      await db.query('DELETE FROM products WHERE sku = ANY($1)', [freshProducts(seed, 1).map((p) => p.sku)]);
    });

    /** Signs the editor in and returns the code from the redirect, with the verifier that goes with it. */
    async function codeFor(challenge?: { value: string; method?: string }, state = 'state-1') {
      const { redirect } = await signInThroughForms(
        browserless,
        authorizationUrl({
          client_id: CLI.clientId,
          redirect_uri: CLI.redirectUri,
          response_type: 'code',
          scope: 'openid',
          state,
          code_challenge: challenge?.value,
          code_challenge_method: challenge?.method,
        }),
        CATALOG_EDITOR,
        { stopAt: CLI.redirectUri },
      );
      return redirect;
    }

    test('a person signs in, the code is exchanged with its verifier, and the token changes a product', async ({
      service,
      seed,
    }) => {
      const pkce = pkcePair();
      const redirect = await codeFor({ value: pkce.challenge, method: 'S256' }, 'state-happy');
      expect(redirect?.searchParams.get('state'), 'the state comes back unchanged').toBe('state-happy');
      const code = redirect?.searchParams.get('code');
      expect(code).toBeTruthy();

      const exchanged = await postForm(browserless, 'token', {
        grant_type: 'authorization_code',
        client_id: CLI.clientId,
        redirect_uri: CLI.redirectUri,
        code: code!,
        code_verifier: pkce.verifier,
      });
      expect(exchanged.status()).toBe(200);
      const tokens = tokenResponse.parse(await exchanged.json());
      expect(tokens.token_type).toBe('Bearer');
      const claims = claimsOf(tokens.access_token);
      expect(claims.azp).toBe(CLI.clientId);
      expect(claims.aud).toEqual(expect.arrayContaining(['order-service']));
      expect(claims.preferred_username).toBe(CATALOG_EDITOR.username);

      const [p] = freshProducts(seed, 1);
      const written = await service.put(`/products/${p!.sku}`, {
        data: { name: 'PKCE lamp', priceCents: 900, stock: 1 },
        headers: { authorization: `Bearer ${tokens.access_token}` },
      });
      expect(written.status()).toBe(201);
    });

    test('a code exchanged with the wrong verifier is refused: 400 invalid_grant', async () => {
      const pkce = pkcePair();
      const code = (await codeFor({ value: pkce.challenge, method: 'S256' }))?.searchParams.get('code');
      const refused = await postForm(browserless, 'token', {
        grant_type: 'authorization_code',
        client_id: CLI.clientId,
        redirect_uri: CLI.redirectUri,
        code: code!,
        code_verifier: pkcePair().verifier,
      });
      expect(refused.status()).toBe(400);
      expect(oauthError.parse(await refused.json())).toEqual({
        error: 'invalid_grant',
        error_description: 'PKCE verification failed: Code mismatch',
      });
    });

    test('a code exchanged without its verifier is refused: 400 invalid_grant', async () => {
      const code = (await codeFor({ value: pkcePair().challenge, method: 'S256' }))?.searchParams.get('code');
      const refused = await postForm(browserless, 'token', {
        grant_type: 'authorization_code',
        client_id: CLI.clientId,
        redirect_uri: CLI.redirectUri,
        code: code!,
      });
      expect(refused.status()).toBe(400);
      expect(oauthError.parse(await refused.json())).toEqual({
        error: 'invalid_grant',
        error_description: 'PKCE code verifier not specified',
      });
    });

    test('a code is good once: exchanged again, it is refused', async () => {
      const pkce = pkcePair();
      const code = (await codeFor({ value: pkce.challenge, method: 'S256' }))?.searchParams.get('code');
      const exchange = () =>
        postForm(browserless, 'token', {
          grant_type: 'authorization_code',
          client_id: CLI.clientId,
          redirect_uri: CLI.redirectUri,
          code: code!,
          code_verifier: pkce.verifier,
        });
      expect((await exchange()).status()).toBe(200);
      const replayed = await exchange();
      expect(replayed.status()).toBe(400);
      expect(oauthError.parse(await replayed.json())).toEqual({
        error: 'invalid_grant',
        error_description: 'Code not valid',
      });
    });

    test('without a code challenge, or with the plain method, Keycloak sends the person back with an error, not a code', async () => {
      const missing = await codeFor(undefined);
      expect(missing?.searchParams.get('code')).toBeNull();
      expect(missing?.searchParams.get('error')).toBe('invalid_request');
      expect(missing?.searchParams.get('error_description')).toBe('Missing parameter: code_challenge_method');

      const plain = await codeFor({ value: pkcePair().verifier, method: 'plain' });
      expect(plain?.searchParams.get('code')).toBeNull();
      expect(plain?.searchParams.get('error')).toBe('invalid_request');
      expect(plain?.searchParams.get('error_description')).toBe(
        'Invalid parameter: code challenge method is not matching the configured one',
      );
    });

    // The password grant hands the person's password to the client, which then holds it; it cannot do
    // multi-factor sign-in or consent, and OAuth 2.1 removes it. No client of this realm allows it.
    test('the password grant is not offered: 400 unauthorized_client, for public and confidential clients alike', async () => {
      const clients: Record<string, string>[] = [
        { client_id: CLI.clientId },
        { client_id: 'web', client_secret: clientSecret('web') },
      ];
      for (const client of clients) {
        const refused = await postForm(browserless, 'token', {
          grant_type: 'password',
          ...client,
          username: CATALOG_EDITOR.username,
          password: CATALOG_EDITOR.password,
        });
        expect(refused.status(), client.client_id).toBe(400);
        expect(oauthError.parse(await refused.json())).toEqual({
          error: 'unauthorized_client',
          error_description: 'Client not allowed for direct access grants',
        });
      }
    });
  },
);
