import type { APIRequestContext } from '@playwright/test';
import { claimsOf, clientToken, CLIENTS } from '../../src/auth';
import { expect, test } from '../../src/fixtures';
import { clientSecret } from '../../src/token-manager';
import {
  CATALOG_EDITOR,
  clientBasic,
  oauthError,
  oidcUrl,
  signInWithPkce,
  tokenResponse,
} from '../../src/oauth';

// Standard token exchange (RFC 8693, Keycloak's V2): a backend ("exchanger") that holds a person's
// token trades it for one meant for the next service down the line, still on the person's behalf.
// The person's token must name the exchanger as an audience: a token cannot be exchanged by a client
// it was not given to. And the exchanger can only ask for audiences its own client scopes allow.

const EXCHANGER = { clientId: 'exchanger', secret: clientSecret('exchanger') };
const TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token';

test.describe(
  'OAuth 2.0: token exchange',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    let request: APIRequestContext;
    test.beforeEach(async ({ authEnabled, playwright }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
      request = await playwright.request.newContext();
    });
    test.afterEach(async () => request.dispose());

    /** The editor's access token from the command-line client, whose audiences include the exchanger. */
    const personToken = async () => (await signInWithPkce(request, CATALOG_EDITOR)).access_token;

    const exchange = (subjectToken: string, audience?: string) =>
      request.post(oidcUrl('token'), {
        headers: { authorization: clientBasic(EXCHANGER.clientId, EXCHANGER.secret) },
        form: {
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          subject_token: subjectToken,
          subject_token_type: TOKEN_TYPE,
          requested_token_type: TOKEN_TYPE,
          ...(audience ? { audience } : {}),
        },
      });

    test('a person’s token, exchanged, becomes one for the order service, still on the person’s behalf', async () => {
      const subject = await personToken();
      const response = await exchange(subject, 'order-service');
      expect(response.status()).toBe(200);
      const exchanged = tokenResponse.parse(await response.json());
      expect(exchanged.issued_token_type).toBe(TOKEN_TYPE);
      const claims = claimsOf(exchanged.access_token);
      expect(claims.sub, 'the same person').toBe(claimsOf(subject).sub);
      expect(claims.azp, 'now issued to the exchanger').toBe(EXCHANGER.clientId);
      expect(claims.aud).toEqual('order-service');
    });

    test('an audience the exchanger may not ask for is refused: 400 invalid_request', async () => {
      const refused = await exchange(await personToken(), 'web');
      expect(refused.status()).toBe(400);
      expect(oauthError.parse(await refused.json())).toEqual({
        error: 'invalid_request',
        error_description: 'Requested audience not available: web',
      });
    });

    test('a token that was not given to the exchanger cannot be exchanged by it', async () => {
      // catalog-admin-cli's own token names only the order service as its audience.
      const refused = await exchange(await clientToken(CLIENTS.catalogAdmin), 'order-service');
      expect(refused.status()).toBe(403);
      expect(oauthError.parse(await refused.json())).toEqual({
        error: 'access_denied',
        error_description: 'Client is not within the token audience',
      });
    });

    test('a client without exchange switched on cannot exchange at all', async () => {
      const refused = await request.post(oidcUrl('token'), {
        form: {
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          client_id: 'web',
          client_secret: clientSecret('web'),
          subject_token: await personToken(),
          subject_token_type: TOKEN_TYPE,
        },
      });
      expect(refused.status()).toBe(400);
      expect(oauthError.parse(await refused.json())).toEqual({
        error: 'invalid_request',
        error_description: 'Standard token exchange is not enabled for the requested client',
      });
    });
  },
);
