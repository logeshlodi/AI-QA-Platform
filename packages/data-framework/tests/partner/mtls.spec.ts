import fs from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, PlaywrightWorkerArgs } from '@playwright/test';
import { expect, freshProducts, test } from '../../src/fixtures';
import { stack } from '../../src/stack';

// The token matrix, part 2: mutual TLS. Partners read stock through the edge's mTLS address
// (infrastructure/docker/edge/Caddyfile, port 8444), presenting a client certificate with Playwright's
// clientCertificates option. The edge refuses, during the handshake, a certificate the partner CA did
// not issue and a client with none; the order service refuses a certificate whose name is not listed,
// and certificate headers that did not come through the edge.

const certificate = (name: string) => ({
  certPath: path.join(stack.mtlsDir, `${name}.pem`),
  keyPath: path.join(stack.mtlsDir, `${name}-key.pem`),
});

test.describe('Partner mutual TLS', { tag: ['@auth', '@security', '@regression', '@team-orders'] }, () => {
  test.skip(!stack.hasEdge, 'no TLS edge in this environment (the Kubernetes chart has none)');
  test.skip(
    !fs.existsSync(path.join(stack.mtlsDir, 'ca.pem')),
    `no client certificates in ${stack.mtlsDir}: the stack makes them at start-up (mtls-certs)`,
  );

  /** A request context that presents `name`'s certificate (or none) to the mTLS address. */
  async function partner(
    playwright: PlaywrightWorkerArgs['playwright'],
    name?: string,
  ): Promise<APIRequestContext> {
    return playwright.request.newContext({
      baseURL: stack.edgeMtlsUrl,
      // The edge's server certificate comes from Caddy's private authority (tls.spec.ts checks it).
      ignoreHTTPSErrors: true,
      clientCertificates: name ? [{ origin: new URL(stack.edgeMtlsUrl).origin, ...certificate(name) }] : [],
    });
  }

  test('a partner with a listed certificate reads the stock, and the service names who it was for', async ({
    playwright,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1, { stock: 6 }));
    const partnerA = await partner(playwright, 'partner-a');
    const response = await partnerA.get(`/partner/mtls/stock/${product!.sku}`);
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ sku: product!.sku, stock: 6, client: 'partner-a' });
    await partnerA.dispose();
  });

  test('a certificate from the partner CA whose name is not listed: 403, naming it', async ({
    playwright,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    const partnerB = await partner(playwright, 'partner-b');
    const response = await partnerB.get(`/partner/mtls/stock/${product!.sku}`);
    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ error: 'the certificate for partner-b may not read stock' });
    await partnerB.dispose();
  });

  test('a certificate the partner CA did not issue is refused in the handshake: unknown CA', async ({
    playwright,
  }) => {
    const stranger = await partner(playwright, 'stranger');
    await expect(stranger.get('/partner/mtls/stock/ANY')).rejects.toThrow(/alert unknown ca/);
    await stranger.dispose();
  });

  test('no certificate at all is refused in the handshake: certificate required', async ({ playwright }) => {
    const anonymous = await partner(playwright);
    await expect(anonymous.get('/partner/mtls/stock/ANY')).rejects.toThrow(
      /alert certificate required|alert handshake failure/,
    );
    await anonymous.dispose();
  });

  test('the certificate headers sent to the order service directly count for nothing', async ({
    service,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    const forged = await service.get(`/partner/mtls/stock/${product!.sku}`, {
      headers: {
        'x-client-cert-subject': 'CN=partner-a,O=AIQA partners',
        'x-client-cert-sha256': 'a'.repeat(64),
        'x-edge-secret': 'test-only-guessed-secret',
      },
    });
    expect(forged.status()).toBe(401);
    expect(await forged.json()).toEqual({
      error: 'a client certificate is required: use the mutual TLS address',
    });
  });

  test('the plain TLS address does not pass on certificate headers a client made up', async ({
    playwright,
    stockProducts,
    seed,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1));
    const plainTls = await playwright.request.newContext({
      baseURL: stack.edgeHttpsUrl,
      ignoreHTTPSErrors: true,
    });
    const response = await plainTls.get(`/partner/mtls/stock/${product!.sku}`, {
      headers: {
        'x-client-cert-subject': 'CN=partner-a,O=AIQA partners',
        'x-client-cert-sha256': 'a'.repeat(64),
        'x-edge-secret': 'dev-only-edge-shared-secret',
      },
    });
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({
      error: 'a client certificate is required: use the mutual TLS address',
    });
    await plainTls.dispose();
  });
});
