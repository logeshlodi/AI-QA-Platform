import { snapshotText } from '@aiqa/shared';
import { expect, freshProducts, test } from '../../src/fixtures';

// Snapshots of whole API responses. Ids, timestamps and the test's own SKUs differ on every run, so
// each body is redacted first (@aiqa/shared redact): those values become numbered placeholders and
// keys are sorted, and what is left must match the file under tests/__snapshots__ exactly. A field
// added, removed or renamed, or a changed wording, fails here even where the schema still allows it.
// After a deliberate change: pnpm --filter @aiqa/data-framework exec playwright test
//   tests/http/redacted-snapshots.spec.ts --update-snapshots, then review the diff.

test.describe(
  'Order service responses, redacted snapshots',
  { tag: ['@http', '@regression', '@team-orders'] },
  () => {
    test('an accepted, then confirmed, order', async ({ service, seed, stockProducts }) => {
      const [a, b] = await stockProducts(
        freshProducts(seed, 2, { stock: 5 }).map((p, i) => ({ ...p, priceCents: i === 0 ? 1250 : 399 })),
      );
      const lines = [
        { sku: a!.sku, quantity: 2, unitPriceCents: 1250 },
        { sku: b!.sku, quantity: 3, unitPriceCents: 399 },
      ];
      const id = crypto.randomUUID();
      const skus = { [a!.sku]: 'sku', [b!.sku]: 'sku' };
      const accepted = await service.post('/orders', {
        data: { id, customerId: crypto.randomUUID(), currency: 'USD', totalCents: 3697, lines },
      });
      expect(accepted.status()).toBe(202);
      expect(snapshotText(await accepted.json())).toMatchSnapshot('order-accepted.json');

      await expect
        .poll(async () => ((await (await service.get(`/orders/${id}`)).json()) as { status?: string }).status)
        .toBe('confirmed');
      const confirmed = await service.get(`/orders/${id}`);
      expect(snapshotText(await confirmed.json(), { values: skus })).toMatchSnapshot('order-confirmed.json');
    });

    test('an order refused for stock', async ({ service, seed, stockProducts }) => {
      const [p] = await stockProducts(freshProducts(seed, 1, { stock: 1, priceCents: 700 }));
      const id = crypto.randomUUID();
      await service.post('/orders', {
        data: {
          id,
          customerId: crypto.randomUUID(),
          currency: 'USD',
          totalCents: 1400,
          lines: [{ sku: p!.sku, quantity: 2, unitPriceCents: 700 }],
        },
      });
      await expect
        .poll(async () => ((await (await service.get(`/orders/${id}`)).json()) as { status?: string }).status)
        .toBe('rejected');
      const rejected = await service.get(`/orders/${id}`);
      expect(snapshotText(await rejected.json(), { values: { [p!.sku]: 'sku' } })).toMatchSnapshot(
        'order-rejected.json',
      );
    });

    test('an order that does not exist, as problem details', async ({ service }) => {
      const missing = await service.get(`/orders/${crypto.randomUUID()}`, {
        headers: { accept: 'application/problem+json' },
      });
      expect(missing.status()).toBe(404);
      expect(snapshotText(await missing.json())).toMatchSnapshot('order-not-found.json');
    });
  },
);
