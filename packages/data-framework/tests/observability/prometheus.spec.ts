import { anOrder, type Order } from '@aiqa/test-data-engine';
import { z } from 'zod';
import { stack } from '../../src/stack';
import { expect, freshProducts, test } from '../../src/fixtures';

// Observability: not only that the service exposes metrics (order-flow.spec.ts), but that the
// monitoring the dashboards and alerts rely on sees them: Prometheus scrapes the service, and an
// order the test places moves the counter there.

const vector = z.object({
  status: z.literal('success'),
  data: z.object({ result: z.array(z.object({ value: z.tuple([z.number(), z.string()]) })) }),
});

async function query(promql: string): Promise<number | undefined> {
  const res = await fetch(`${stack.prometheusUrl}/api/v1/query?query=${encodeURIComponent(promql)}`);
  if (!res.ok) throw new Error(`Prometheus answered ${res.status} for ${promql}`);
  const [first] = vector.parse(await res.json()).data.result;
  return first ? Number(first.value[1]) : undefined;
}

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

test.describe(
  'Observability: Prometheus sees the order service',
  { tag: ['@flow', '@observability'] },
  () => {
    test.beforeEach(() => {
      test.skip(!stack.prometheusUrl, 'Prometheus is not part of this stack');
    });

    test('Prometheus scrapes the order service and the scrape is healthy', async () => {
      // The first scrape comes within one interval (5 s) of Prometheus starting.
      await expect.poll(() => query('up{job="order-service"}'), { timeout: 30_000 }).toBe(1);
    });

    test('a confirmed order moves the counter Prometheus stores', async ({
      service,
      seed,
      stockProducts,
    }) => {
      test.setTimeout(60_000);
      const confirmed = () => query('sum(orders_processed_total{outcome="confirmed"})');
      // No series yet means no order has been confirmed since the service started.
      const before = (await confirmed()) ?? 0;

      const order = anOrder(seed)
        .from(await stockProducts(freshProducts(seed, 1, { stock: 5 })))
        .build();
      expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);

      // Other specs place orders too, so the count only has to rise; one scrape interval is 5 s.
      await expect.poll(async () => ((await confirmed()) ?? 0) > before, { timeout: 30_000 }).toBe(true);
    });
  },
);
