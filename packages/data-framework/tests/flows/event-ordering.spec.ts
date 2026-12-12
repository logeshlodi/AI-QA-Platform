import { randomUUID } from 'node:crypto';
import { anOrder, type Order } from '@aiqa/test-data-engine';
import { expect, freshProducts, test } from '../../src/fixtures';
import { TOPICS } from '../../src/stack';

// Event-driven depth: what the service promises about the order of events, beyond "each one is
// handled". Messages with one key share a partition, and the service handles a partition one
// message at a time, so it must finish each order before it starts the next one.

const placed = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

test.describe('Event-driven: ordering within a partition', { tag: ['@flow', '@kafka'] }, () => {
  test('orders sent with one key are handled one at a time, in the order sent', async ({
    bus,
    mongo,
    seed,
    stockProducts,
  }) => {
    test.setTimeout(60_000);
    const products = await stockProducts(freshProducts(seed, 2, { stock: 100 }));
    const orders = Array.from({ length: 5 }, (_, i) =>
      anOrder(seed + i)
        .from(products)
        .build(),
    );
    // One key for all five puts them on one partition, in this order.
    const key = `ordering-${randomUUID()}`;
    for (const order of orders) await bus.publish(TOPICS.placed, key, placed(order));

    const ids = orders.map((o) => o.id);
    await expect
      .poll(() => bus.messages(TOPICS.confirmed, (m) => ids.includes(m.key ?? '')).length, {
        timeout: 45_000,
      })
      .toBe(orders.length);

    // The audit trail records when each step happened. Sorted by time, the steps must read
    // received, confirmed, received, confirmed... in the order the orders were sent.
    const steps = await mongo
      .collection<{ orderId: string; event: string; at: Date }>('order_audit')
      .find({ orderId: { $in: ids }, event: { $in: ['received', 'confirmed'] } })
      // Two steps can share a millisecond; the ObjectId's counter keeps the order they were written in.
      .sort({ at: 1, _id: 1 })
      .toArray();
    expect(steps.map((s) => `${ids.indexOf(s.orderId)} ${s.event}`)).toEqual(
      ids.flatMap((_, i) => [`${i} received`, `${i} confirmed`]),
    );
  });

  test('a duplicate delivered after later orders does not reopen the earlier one', async ({
    bus,
    db,
    seed,
    stockProducts,
  }) => {
    test.setTimeout(60_000);
    const products = await stockProducts(freshProducts(seed, 1, { stock: 100 }));
    const [first, second] = [
      anOrder(seed).from(products).build(),
      anOrder(seed + 1)
        .from(products)
        .build(),
    ];
    const key = `replay-${randomUUID()}`;
    // first, second, then first again: a redelivery that arrives late, as after a consumer restart.
    for (const order of [first!, second!, first!]) await bus.publish(TOPICS.placed, key, placed(order));

    await expect
      .poll(() => bus.messages(TOPICS.confirmed, (m) => m.key === first!.id || m.key === second!.id).length, {
        timeout: 45_000,
      })
      .toBe(2);
    const rows = await db.query<{ id: string; status: string }>(
      'SELECT id, status FROM orders WHERE id = ANY($1) ORDER BY id',
      [[first!.id, second!.id]],
    );
    expect(rows.rows.map((r) => r.status)).toEqual(['confirmed', 'confirmed']);
    // Stock moved once per order, not once per message.
    const used = [first!, second!].flatMap((o) => o.lines).reduce((n, l) => n + l.quantity, 0);
    const stock = await db.query<{ stock: number }>('SELECT stock FROM products WHERE sku = $1', [
      products[0]!.sku,
    ]);
    expect(stock.rows[0]!.stock).toBe(100 - used);
  });
});
