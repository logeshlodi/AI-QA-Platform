import { anOrder, type Order } from '@aiqa/test-data-engine';
import { stack } from '../../src/stack';
import { Toxiproxy } from '../../src/toxiproxy';
import { expect, freshProducts, test } from '../../src/fixtures';

// Resilience and chaos: Toxiproxy sits between the order service and Postgres and MongoDB, and
// these specs slow or cut those links while orders flow. A fault reaches every request the service
// handles, so these run in their own project ("faults", playwright.config.ts) after the rest of the
// data suites, one test at a time, and each heals the links afterwards, pass or fail.

const toxiproxy = stack.toxiproxyUrl ? new Toxiproxy(stack.toxiproxyUrl) : undefined;

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

const stockOf = async (db: import('pg').Pool, skus: string[]) =>
  Object.fromEntries(
    (
      await db.query<{ sku: string; stock: number }>('SELECT sku, stock FROM products WHERE sku = ANY($1)', [
        skus,
      ])
    ).rows.map((r) => [r.sku, r.stock]),
  );

test.describe('Dependency faults (Toxiproxy)', { tag: ['@flow', '@resilience'] }, () => {
  test.beforeEach(async () => {
    test.skip(!toxiproxy, 'Toxiproxy is not part of this stack');
    await expect.poll(() => toxiproxy!.isUp(), { message: 'Toxiproxy answers' }).toBe(true);
  });

  test.afterEach(async () => {
    await toxiproxy?.heal('postgres');
    await toxiproxy?.heal('mongo');
  });

  test('a slow Postgres slows reads down but every answer is still right', async ({
    service,
    seed,
    stockProducts,
  }) => {
    const order = anOrder(seed)
      .from(await stockProducts(freshProducts(seed, 1, { stock: 5 })))
      .build();
    expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
    const status = async () =>
      ((await (await service.get(`/orders/${order.id}`)).json()) as { status?: string }).status;
    await expect.poll(status).toBe('confirmed');

    await toxiproxy!.add('postgres', 'slow', { type: 'latency', attributes: { latency: 400 } });
    const started = Date.now();
    const read = await service.get(`/orders/${order.id}`);
    const took = Date.now() - started;
    expect(read.status()).toBe(200);
    expect(((await read.json()) as { status: string }).status).toBe('confirmed');
    expect(took, 'the read waited for the slow database').toBeGreaterThanOrEqual(400);
  });

  test('an order placed while Postgres is cut off is confirmed once the link is back, exactly once', async ({
    db,
    service,
    seed,
    stockProducts,
  }) => {
    test.setTimeout(90_000);
    const products = await stockProducts(freshProducts(seed, 1, { stock: 10 }));
    const order = anOrder(seed).from(products).build();
    const ordered = order.lines.reduce((n, l) => n + l.quantity, 0);

    await toxiproxy!.setEnabled('postgres', false);
    // Taking the order only needs Kafka, so it is still accepted.
    expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
    // While the link is down the order cannot be stored: the service keeps retrying the message.
    const stored = async () =>
      (await db.query('SELECT status FROM orders WHERE id = $1', [order.id])).rows as { status: string }[];
    expect(await stored()).toEqual([]);
    await toxiproxy!.setEnabled('postgres', true);

    await expect.poll(stored, { timeout: 60_000 }).toEqual([{ status: 'confirmed' }]);
    // Stock moved once, even though the message was handled more than once.
    expect(await stockOf(db, [products[0]!.sku])).toEqual({ [products[0]!.sku]: 10 - ordered });
  });

  test('chaos: orders keep flowing while MongoDB drops connections and Postgres lags', async ({
    db,
    mongo,
    service,
    seed,
    stockProducts,
  }) => {
    test.setTimeout(120_000);
    const products = await stockProducts(freshProducts(seed, 4, { stock: 100 }));
    const orders = Array.from({ length: 8 }, (_, i) =>
      anOrder(seed + i)
        .from(products)
        .build(),
    );

    // A third of new MongoDB connections are reset as soon as the server answers, and every
    // Postgres reply comes 50 to 250 ms late.
    await toxiproxy!.add('mongo', 'drops', { type: 'reset_peer', attributes: { timeout: 0 } }, 0.3);
    await toxiproxy!.add('postgres', 'lag', { type: 'latency', attributes: { latency: 150, jitter: 100 } });

    for (const order of orders)
      expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);

    const ids = orders.map((o) => o.id);
    const confirmed = async () =>
      Number(
        (
          await db.query<{ n: string }>(
            "SELECT count(*) AS n FROM orders WHERE id = ANY($1) AND status = 'confirmed'",
            [ids],
          )
        ).rows[0]!.n,
      );
    await expect.poll(confirmed, { timeout: 90_000 }).toBe(orders.length);
    await toxiproxy!.heal('mongo');
    await toxiproxy!.heal('postgres');

    // Every order reserved its stock exactly once.
    const expected = Object.fromEntries(products.map((p) => [p.sku, 100]));
    for (const line of orders.flatMap((o) => o.lines)) expected[line.sku]! -= line.quantity;
    expect(
      await stockOf(
        db,
        products.map((p) => p.sku),
      ),
    ).toEqual(expected);

    // A reset can lose MongoDB's reply to a write that succeeded, so the service writes the step
    // again; the unique index on (orderId, event) turns that into a no-op. Each step, exactly once.
    for (const id of ids) {
      const events = await mongo.collection('order_audit').find({ orderId: id }).toArray();
      expect(events.map((e) => String(e.event)).sort(), id).toEqual(['confirmed', 'received']);
    }
  });
});
