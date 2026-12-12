import { anOrder, type Order } from '@aiqa/test-data-engine';
import { expect, freshProducts, test } from '../../src/fixtures';

// The OWASP API Security Top 10 (2023) categories that the other HTTP specs leave open. Which spec
// covers each category, and which do not apply to this service, is in docs/security/owasp-api-top10.md.
// These run only against the local order service, like every other security check in this repo.

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

// What the service may show a caller about itself. A stack frame, a file path or a dependency's own
// words in a body would tell an attacker how the service is built.
const INTERNALS = [/\bat \S+ \(/, /node_modules/, /\.ts:\d+/, /ECONNREFUSED/, /\bpg\b|postgres/i];

test.describe(
  'OWASP API Security Top 10',
  { tag: ['@security', '@http', '@regression', '@team-orders'] },
  () => {
    test('API3: PUT /products/{sku} keeps only the fields the document lists, and answers with no more', async ({
      catalogAdmin,
      db,
      seed,
    }) => {
      const [p, other] = freshProducts(seed, 2);
      const response = await catalogAdmin.put(`/products/${p!.sku}`, {
        data: { name: p!.name, priceCents: 1999, stock: 5, sku: other!.sku, id: 1, createdAt: '2000-01-01' },
      });
      expect(response.status()).toBe(201);
      // The sku comes from the path, never from the body, and nothing beyond the four fields comes back.
      expect(await response.json()).toEqual({ sku: p!.sku, name: p!.name, priceCents: 1999, stock: 5 });
      expect((await db.query('SELECT 1 FROM products WHERE sku = $1', [other!.sku])).rowCount).toBe(0);
    });

    test('API3: a status in the body of POST /orders does not decide the order', async ({
      service,
      seed,
      stockProducts,
    }) => {
      const [scarce] = await stockProducts(freshProducts(seed, 1, { stock: 1 }));
      const order = anOrder(seed)
        .withLines([{ sku: scarce!.sku, quantity: 2, unitPriceCents: scarce!.priceCents }])
        .build();
      const accepted = await service.post('/orders', {
        data: { ...body(order), status: 'confirmed', rejectionReason: null },
      });
      expect(accepted.status()).toBe(202);
      // Only the stock check decides: two units of a product with one in stock is still rejected.
      await expect
        .poll(async () => {
          const stored = await service.get(`/orders/${order.id}`);
          return stored.ok() ? (await stored.json()).status : stored.status();
        })
        .toBe('rejected');
    });

    test('API8: refusals carry the security headers and tell the caller nothing about the internals', async ({
      service,
    }) => {
      const refusals = [
        await service.get('/no-such-route'),
        await service.get(`/orders/${crypto.randomUUID()}`),
        await service.post('/orders', { headers: { 'content-type': 'application/json' }, data: '{"id": ' }),
        await service.post('/orders', { data: { id: 'not-a-uuid' } }),
        await service.post('/orders', { data: { padding: 'x'.repeat(70 * 1024) } }),
      ];
      for (const response of refusals) {
        const label = `${response.status()} ${response.url()}`;
        expect(response.status(), label).toBeGreaterThanOrEqual(400);
        expect(response.status(), label).toBeLessThan(500);
        const headers = response.headers();
        expect(headers['x-content-type-options'], label).toBe('nosniff');
        expect(headers['cross-origin-resource-policy'], label).toBe('same-origin');
        const text = await response.text();
        for (const pattern of INTERNALS) expect(text, label).not.toMatch(pattern);
      }
    });

    test('API8: methods the service does not serve are refused cleanly, and no origin may read it', async ({
      service,
    }) => {
      for (const method of ['PATCH', 'DELETE', 'TRACE', 'OPTIONS']) {
        const response = await service.fetch('/orders', { method });
        expect(response.status(), method).toBe(404);
        // No cross-origin headers at all: a browser on another site may not read the answers.
        expect(response.headers()['access-control-allow-origin'], method).toBeUndefined();
        expect(response.headers()['x-powered-by'], method).toBeUndefined();
      }
    });
  },
);
