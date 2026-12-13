import { anOrder } from '@aiqa/test-data-engine';
import { expect, freshProducts, test } from '../../src/fixtures';
import { TOPICS } from '../../src/stack';

// Consumer lag: how many messages on orders.placed the order service has not handled yet. A service
// that keeps up brings it back to 0 after a burst; one that falls behind (a slow dependency, a stuck
// partition) shows here before anyone notices late orders. Other suites publish orders at the same
// time, so the check is that the lag drains to 0, not what it peaked at.

const GROUP = 'order-service';

test.describe('Kafka: consumer lag', { tag: ['@kafka', '@performance'] }, () => {
  test('a burst of orders is worked off and the lag returns to 0 on every partition', async ({
    bus,
    db,
    seed,
    stockProducts,
  }) => {
    test.setTimeout(90_000);
    const products = await stockProducts(freshProducts(seed, 3, { stock: 1000 }));
    const orders = Array.from({ length: 30 }, (_, i) =>
      anOrder(seed + i)
        .from(products)
        .build(),
    );

    for (const order of orders) await bus.publish(TOPICS.placed, order.id, order);

    const decided = async () =>
      Number(
        (
          await db.query<{ n: string }>('SELECT count(*) AS n FROM orders WHERE id = ANY($1)', [
            orders.map((o) => o.id),
          ])
        ).rows[0]!.n,
      );
    await expect.poll(decided, { timeout: 60_000, message: 'every order is decided' }).toBe(orders.length);
    // Offsets are committed after handling, so the lag reaches 0 shortly after the last decision.
    await expect
      .poll(async () => (await bus.consumerLag(GROUP, TOPICS.placed)).byPartition, {
        timeout: 30_000,
        message: 'the order service has caught up on every partition',
      })
      .toEqual([0, 0, 0]);
  });
});
