import type { APIRequestContext } from '@playwright/test';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { claimsOf } from '../../src/auth';
import { expect, test } from '../../src/fixtures';
import { atHash, CATALOG_EDITOR, CLI, oidcUrl, postForm, realmUrl, signInWithPkce } from '../../src/oauth';

// OpenID Connect on top of the code flow: the ID token says who signed in, and a client must check it
// before believing it (signature, issuer, audience, nonce, at_hash); userinfo answers the same
// question for an access token; and logout ends the session, so its tokens stop working.

const userinfo = z.object({ sub: z.string(), preferred_username: z.string(), email: z.string().optional() });

test.describe(
  'OpenID Connect: ID token, userinfo and logout',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    let request: APIRequestContext;
    test.beforeEach(async ({ authEnabled, playwright }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
      request = await playwright.request.newContext();
    });
    test.afterEach(async () => request.dispose());

    test('the ID token is signed by the realm, for this client, echoes the nonce and binds the access token', async () => {
      const nonce = `nonce-${test.info().testId}`;
      const tokens = await signInWithPkce(request, CATALOG_EDITOR, { nonce });
      expect(tokens.id_token).toBeTruthy();
      const { payload, protectedHeader } = await jwtVerify(
        tokens.id_token!,
        createRemoteJWKSet(new URL(oidcUrl('certs'))),
        { issuer: realmUrl(), audience: CLI.clientId },
      );
      expect(protectedHeader.alg).toBe('RS256');
      expect(payload.typ).toBe('ID');
      expect(payload.nonce).toBe(nonce);
      expect(payload.azp).toBe(CLI.clientId);
      expect(payload.at_hash, 'at_hash ties this ID token to the access token issued with it').toBe(
        atHash(tokens.access_token),
      );
      expect(payload.sub).toBe(claimsOf(tokens.access_token).sub);
    });

    test('userinfo answers for the access token, about the same person', async () => {
      const tokens = await signInWithPkce(request, CATALOG_EDITOR);
      const response = await request.get(oidcUrl('userinfo'), {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      });
      expect(response.status()).toBe(200);
      const me = userinfo.parse(await response.json());
      expect(me).toMatchObject({
        sub: claimsOf(tokens.access_token).sub,
        preferred_username: CATALOG_EDITOR.username,
        email: CATALOG_EDITOR.email,
      });
    });

    test('userinfo refuses no token, and an ID token in place of an access token', async () => {
      const none = await request.get(oidcUrl('userinfo'));
      expect(none.status()).toBe(401);
      expect(none.headers()['www-authenticate']).toMatch(/^Bearer /);

      const tokens = await signInWithPkce(request, CATALOG_EDITOR);
      const withIdToken = await request.get(oidcUrl('userinfo'), {
        headers: { authorization: `Bearer ${tokens.id_token}` },
      });
      expect(withIdToken.status()).toBe(401);
      expect(withIdToken.headers()['www-authenticate']).toContain('error="invalid_token"');
    });

    test('logout ends the session: its refresh token is refused and userinfo no longer answers', async () => {
      const tokens = await signInWithPkce(request, CATALOG_EDITOR);
      const loggedOut = await postForm(request, 'logout', {
        client_id: CLI.clientId,
        refresh_token: tokens.refresh_token!,
      });
      expect(loggedOut.status()).toBe(204);

      const refreshed = await postForm(request, 'token', {
        grant_type: 'refresh_token',
        client_id: CLI.clientId,
        refresh_token: tokens.refresh_token!,
      });
      expect(refreshed.status()).toBe(400);
      expect(await refreshed.json()).toEqual({
        error: 'invalid_grant',
        error_description: 'Session not active',
      });

      const me = await request.get(oidcUrl('userinfo'), {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      });
      expect(me.status()).toBe(401);
    });

    test('RP-initiated logout with the ID token sends the person back to the registered address, and no other', async () => {
      const tokens = await signInWithPkce(request, CATALOG_EDITOR);
      const back = 'http://127.0.0.1:8765/signed-out';
      const out = await request.get(
        `${oidcUrl('logout')}?${new URLSearchParams({ id_token_hint: tokens.id_token!, post_logout_redirect_uri: back, state: 's1' })}`,
        { maxRedirects: 0 },
      );
      expect(out.status()).toBe(302);
      expect(out.headers()['location']).toBe(`${back}?state=s1`);

      const again = await signInWithPkce(request, CATALOG_EDITOR);
      const elsewhere = await request.get(
        `${oidcUrl('logout')}?${new URLSearchParams({ id_token_hint: again.id_token!, post_logout_redirect_uri: 'https://attacker.example/' })}`,
        { maxRedirects: 0 },
      );
      expect(elsewhere.status()).toBe(400);
      expect(await elsewhere.text()).toContain('Invalid redirect uri');
    });
  },
);
