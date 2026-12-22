import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, APIResponse, PlaywrightWorkerArgs } from '@playwright/test';
import { claimsOf } from '../../src/auth';
import { expect, freshProducts, test } from '../../src/fixtures';
import { stack } from '../../src/stack';

// The token matrix's mTLS row, second half: access tokens bound to a client certificate (RFC 8705).
// The realm's catalog-admin-mtls client signs in with the partner-a certificate instead of a secret,
// at Keycloak behind the edge's mutual TLS address (infrastructure/docker/edge/Caddyfile, 8444), and
// Keycloak puts the certificate's thumbprint in the token (cnf x5t#S256). The order service accepts
// the token only from a client presenting that certificate (apps/order-service/src/auth.ts).

const CLIENT = 'catalog-admin-mtls';
const TOKEN_PATH = '/realms/aiqa/protocol/openid-connect/token';
const product = { name: 'Bound lamp', priceCents: 1500, stock: 3 };

/** The x5t#S256 of a PEM certificate: SHA-256 of its DER bytes, base64url (RFC 8705 section 3.1). */
function thumbprintOf(pemFile: string): string {
  const pem = fs.readFileSync(pemFile, 'utf8');
  const der = Buffer.from(pem.replace(/-----(BEGIN|END) CERTIFICATE-----|\s/g, ''), 'base64');
  return createHash('sha256').update(der).digest('base64url');
}

test.describe(
  'Certificate-bound tokens (RFC 8705)',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    test.skip(!stack.hasEdge, 'no TLS edge in this environment (the Kubernetes chart has none)');
    test.skip(
      !fs.existsSync(path.join(stack.mtlsDir, 'ca.pem')),
      `no client certificates in ${stack.mtlsDir}: the stack makes them at start-up (mtls-certs)`,
    );
    test.beforeEach(({ authEnabled }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
    });
    test.afterEach(async ({ db, seed }) => {
      await db.query('DELETE FROM products WHERE sku = ANY($1)', [freshProducts(seed, 1).map((p) => p.sku)]);
    });

    /** A request context on the mTLS address that presents `name`'s certificate. */
    function withCertificate(
      playwright: PlaywrightWorkerArgs['playwright'],
      name: string,
    ): Promise<APIRequestContext> {
      return playwright.request.newContext({
        baseURL: stack.edgeMtlsUrl,
        // The edge's server certificate comes from Caddy's private authority (tls.spec.ts checks it).
        ignoreHTTPSErrors: true,
        clientCertificates: [
          {
            origin: new URL(stack.edgeMtlsUrl).origin,
            certPath: path.join(stack.mtlsDir, `${name}.pem`),
            keyPath: path.join(stack.mtlsDir, `${name}-key.pem`),
          },
        ],
      });
    }

    /** Client credentials for catalog-admin-mtls: no secret, the certificate is the credential. */
    function tokenRequest(context: APIRequestContext): Promise<APIResponse> {
      return context.post(TOKEN_PATH, { form: { grant_type: 'client_credentials', client_id: CLIENT } });
    }

    async function boundToken(context: APIRequestContext): Promise<string> {
      const response = await tokenRequest(context);
      expect(response.status(), await response.text()).toBe(200);
      return ((await response.json()) as { access_token: string }).access_token;
    }

    test('Keycloak signs the client in by its certificate and binds the token to it', async ({
      playwright,
    }) => {
      const partnerA = await withCertificate(playwright, 'partner-a');
      const token = await boundToken(partnerA);
      expect(claimsOf(token).cnf).toEqual({
        'x5t#S256': thumbprintOf(path.join(stack.mtlsDir, 'partner-a.pem')),
      });
      await partnerA.dispose();
    });

    test("another partner's certificate cannot sign in as this client", async ({ playwright }) => {
      const partnerB = await withCertificate(playwright, 'partner-b');
      const response = await tokenRequest(partnerB);
      expect(response.status()).toBe(401);
      expect(await response.json()).toMatchObject({ error: 'invalid_client' });
      await partnerB.dispose();
    });

    test('a certificate sent to Keycloak directly in the usual header gets no token', async ({
      playwright,
    }) => {
      // Anyone can copy a certificate: it is public. Without the edge's handshake nobody has shown
      // they hold its key, so Keycloak must not take the header from a caller that is not the edge.
      const pem = fs.readFileSync(path.join(stack.mtlsDir, 'partner-a.pem'), 'utf8');
      const keycloak = await playwright.request.newContext();
      const response = await keycloak.post(stack.tokenUrl, {
        headers: { SSL_CLIENT_CERT: pem.replace(/-----(BEGIN|END) CERTIFICATE-----|\s/g, '') },
        form: { grant_type: 'client_credentials', client_id: CLIENT },
      });
      expect(response.status()).toBe(401);
      expect(await response.json()).toMatchObject({ error: 'invalid_client' });
      await keycloak.dispose();
    });

    test('the bound token with its certificate creates a product', async ({ playwright, seed }) => {
      const partnerA = await withCertificate(playwright, 'partner-a');
      const [p] = freshProducts(seed, 1);
      const response = await partnerA.put(`/products/${p!.sku}`, {
        headers: { authorization: `Bearer ${await boundToken(partnerA)}` },
        data: product,
      });
      expect(response.status()).toBe(201);
      await partnerA.dispose();
    });

    test('the same token without the certificate, or with another, is refused', async ({
      playwright,
      service,
      seed,
    }) => {
      const partnerA = await withCertificate(playwright, 'partner-a');
      const partnerB = await withCertificate(playwright, 'partner-b');
      const token = await boundToken(partnerA);
      const [p] = freshProducts(seed, 1);
      const put = (context: APIRequestContext) =>
        context.put(`/products/${p!.sku}`, { headers: { authorization: `Bearer ${token}` }, data: product });

      const expectRefused = async (response: APIResponse, description: string) => {
        expect(response.status()).toBe(401);
        expect(response.headers()['www-authenticate']).toBe(
          `Bearer realm="order-service", error="invalid_token", error_description="${description}"`,
        );
        expect(await response.json()).toEqual({ error: description });
      };
      await test.step('sent to the order service directly: no certificate', async () => {
        await expectRefused(
          await put(service),
          'a certificate-bound token must be sent with its client certificate (mutual TLS)',
        );
      });
      await test.step("sent through the mTLS address with partner-b's certificate", async () => {
        await expectRefused(await put(partnerB), 'the token is bound to another client certificate');
      });
      await Promise.all([partnerA.dispose(), partnerB.dispose()]);
    });
  },
);
