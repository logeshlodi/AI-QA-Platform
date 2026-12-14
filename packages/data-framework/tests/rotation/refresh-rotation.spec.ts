import { CLIENTS } from '../../src/auth';
import { KeycloakAdmin } from '../../src/keycloak-admin';
import { stack } from '../../src/stack';
import { clientSecret } from '../../src/token-manager';
import { expect, freshProducts, test } from '../../src/fixtures';

// Refresh-token rotation with reuse detection, against the stack's Keycloak. Rotation is a realm-wide
// switch ("Revoke Refresh Token"), and the rest of the suites run with it off, so these tests run only
// inside `pnpm test:rotation` (scripts/rotation-check.mjs): it turns rotation on, runs this project and
// the web app's sign-in suite, and turns it back off. Run any other way, they skip.

const admin = new KeycloakAdmin();
const client = CLIENTS.refreshing;

interface Answer {
  status: number;
  error?: string;
  description?: string;
  refresh?: string;
  access?: string;
}

async function tokenCall(params: Record<string, string>): Promise<Answer> {
  const response = await fetch(stack.tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: client, client_secret: clientSecret(client), ...params }),
  });
  const body = (await response.json()) as Record<string, string>;
  return {
    status: response.status,
    ...(body.error ? { error: body.error, description: body.error_description } : {}),
    ...(body.refresh_token ? { refresh: body.refresh_token } : {}),
    ...(body.access_token ? { access: body.access_token } : {}),
  };
}

const refresh = (token: string) => tokenCall({ grant_type: 'refresh_token', refresh_token: token });

test.describe(
  'Refresh-token rotation (realm switched on by pnpm test:rotation)',
  { tag: ['@auth', '@security'] },
  () => {
    test.beforeAll(async ({ authEnabled }) => {
      test.skip(!authEnabled, 'this stack runs without Keycloak');
      const settings = await admin.rotation();
      test.skip(!settings.revokeRefreshToken, 'rotation is off: run these through pnpm test:rotation');
      expect(settings.refreshTokenMaxReuse, 'one use per refresh token').toBe(0);
    });

    test('each refresh hands out a new refresh token, and the new one works', async () => {
      const first = await tokenCall({ grant_type: 'client_credentials' });
      expect(first.refresh, 'the client is set to get refresh tokens').toBeTruthy();
      const second = await refresh(first.refresh!);
      expect(second.status).toBe(200);
      expect(second.refresh).not.toBe(first.refresh);
      expect((await refresh(second.refresh!)).status).toBe(200);
    });

    test('a refresh token used twice is refused, and the whole session with it (reuse detection)', async () => {
      // A stolen copy and the real client both hold the same token; whichever uses it second is the
      // signal. Keycloak then ends the client session, so the newer token the first user got dies too.
      const first = await tokenCall({ grant_type: 'client_credentials' });
      const rotated = await refresh(first.refresh!);
      expect(rotated.status).toBe(200);

      expect(await refresh(first.refresh!)).toEqual({
        status: 400,
        error: 'invalid_grant',
        description: 'Maximum allowed refresh token reuse exceeded',
      });
      expect(await refresh(rotated.refresh!)).toMatchObject({ status: 400, error: 'invalid_grant' });
    });

    test('the access token already handed out keeps working at the order service until it expires', async ({
      db,
      seed,
      service,
    }) => {
      // The order service checks JWTs itself (signature, expiry, audience), without asking Keycloak, so a
      // session ended by reuse detection does not stop an access token already issued: the 5-minute
      // access-token lifetime is what bounds that. This test pins that down rather than hide it.
      const first = await tokenCall({ grant_type: 'client_credentials' });
      await refresh(first.refresh!);
      await refresh(first.refresh!); // reuse: the session ends
      const [product] = freshProducts(seed, 1);
      try {
        // A write that needs the catalog-admin role, so the token is what lets it through.
        const answer = await service.put(`/products/${product!.sku}`, {
          headers: { authorization: `Bearer ${first.access}` },
          data: { name: product!.name, priceCents: product!.priceCents, stock: product!.stock },
        });
        expect(answer.status()).toBe(201);
      } finally {
        await db.query('DELETE FROM products WHERE sku = $1', [product!.sku]);
      }
    });
  },
);
