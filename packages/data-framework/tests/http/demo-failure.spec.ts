import { anOrder } from '@aiqa/test-data-engine';
import { expect, freshProducts, test } from '../../src/fixtures';

// A test that fails on purpose, to show a failure traced to its logs: in the Allure report it carries
// the order service's own log lines for its request id (and Loki and Tempo links in Kubernetes).
// Skipped unless AIQA_DEMO_FAILURE=1, so it never turns a real run red:
//   AIQA_DEMO_FAILURE=1 pnpm test:data --grep @demo-failure   then   pnpm stack:logs && pnpm report:allure

test.describe('Demo: a failure traced to the service logs', { tag: '@demo-failure' }, () => {
  test.skip(!process.env.AIQA_DEMO_FAILURE, 'a failure on purpose: set AIQA_DEMO_FAILURE=1 to run it');

  test('an order for more than is in stock is confirmed (it is not: the service rejects it)', async ({
    service,
    seed,
    stockProducts,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1, { stock: 1 }));
    const first = anOrder(seed).from([product!]).build();
    const order = anOrder(seed)
      .from([product!])
      .withLines(first.lines.map((l) => ({ ...l, quantity: 5 })))
      .build();
    const { id, customerId, currency, totalCents, lines } = order;
    expect(
      (await service.post('/orders', { data: { id, customerId, currency, totalCents, lines } })).status(),
    ).toBe(202);
    // The wrong expectation, on purpose: the service rejects it for insufficient stock and logs why.
    await expect
      .poll(async () => (await (await service.get(`/orders/${order.id}`)).json().catch(() => ({}))).status, {
        timeout: 10_000,
      })
      .toBe('confirmed');
  });
});
