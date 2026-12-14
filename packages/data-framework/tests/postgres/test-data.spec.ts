import { anOrder, type Order } from '@aiqa/test-data-engine';
import {
  baseline,
  counts,
  dropSubset,
  fingerprint,
  integrityProblems,
  reset,
  subset,
} from '../../src/subset';
import { expect, freshProducts, test } from '../../src/fixtures';

// Test data management against the stack's Postgres (src/subset.ts): a subset of the live orders
// copied with its integrity whole, then changed by a "test" and reset to exactly where it started.
// Each test works in schemas of its own, dropped afterwards.

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

test.describe(
  'Postgres: test data subsetting and reset',
  { tag: ['@postgres', '@regression', '@team-orders'] },
  () => {
    const schemas: string[] = [];
    const name = () => {
      const schema = `subset_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
      schemas.push(schema);
      return schema;
    };

    test.afterEach(async ({ db }) => {
      for (const schema of schemas.splice(0)) await dropSubset(db, schema);
    });

    test('a subset of named customers holds all their orders, their lines and the products they name', async ({
      db,
      service,
      seed,
      stockProducts,
    }) => {
      const products = await stockProducts(freshProducts(seed, 2, { stock: 50 }));
      const customers = [{ id: crypto.randomUUID() }, { id: crypto.randomUUID() }];
      const orders = customers.flatMap((customer, c) =>
        [0, 1].map((i) =>
          anOrder(seed + 10 * c + i)
            .from(products)
            .forCustomer(customer)
            .build(),
        ),
      );
      for (const order of orders)
        expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
      for (const order of orders)
        await expect.poll(async () => (await service.get(`/orders/${order.id}`)).status()).toBe(200);

      const schema = name();
      const copied = await subset(db, schema, { customerIds: customers.map((c) => c.id) });
      expect(copied).toMatchObject({ customers: 2, orders: 4, lines: orders.flatMap((o) => o.lines).length });
      expect(copied.products).toBe(new Set(orders.flatMap((o) => o.lines.map((l) => l.sku))).size);

      const client = await db.connect();
      try {
        expect(await integrityProblems(client, schema)).toEqual([]);
        const ids = (
          await client.query<{ id: string }>(`SELECT id FROM ${schema}.orders ORDER BY id`)
        ).rows.map((r) => r.id);
        expect(ids).toEqual(orders.map((o) => o.id).sort());
      } finally {
        client.release();
      }
    });

    test('a subset picked by seed is the same customers every time, so a failing run can be replayed', async ({
      db,
    }) => {
      const a = name();
      const b = name();
      await subset(db, a, { count: 5, seed: 42 });
      await subset(db, b, { count: 5, seed: 42 });
      const customersOf = async (schema: string) =>
        (
          await db.query<{ c: string }>(`SELECT DISTINCT customer_id AS c FROM ${schema}.orders ORDER BY 1`)
        ).rows.map((r) => r.c);
      expect(await customersOf(a)).toEqual(await customersOf(b));
      expect((await customersOf(a)).length).toBeLessThanOrEqual(5);
    });

    test('after a test changes the subset, reset puts every row back as it was', async ({ db }) => {
      const schema = name();
      await subset(db, schema, { count: 5, seed: 7 });
      schemas.push(`${schema}_baseline`);
      await baseline(db, schema);
      const client = await db.connect();
      try {
        const before = await fingerprint(client, schema);
        const sizes = await counts(client, schema);
        // Random customers may include rows another spec wrote straight into Postgres for a moment, so
        // the check here is that reset brings back the same integrity, whatever it was.
        const problems = await integrityProblems(client, schema);

        // What a test might do: delete an order, sell stock, add a product.
        await client.query(
          `DELETE FROM ${schema}.orders WHERE id = (SELECT id FROM ${schema}.orders LIMIT 1)`,
        );
        await client.query(`UPDATE ${schema}.products SET stock = stock + 1`);
        await client.query(`INSERT INTO ${schema}.products VALUES ('RESET-NEW', 'New', 100, 1)`);
        expect(await fingerprint(client, schema)).not.toBe(before);

        await reset(db, schema);
        expect(await fingerprint(client, schema)).toBe(before);
        expect(await counts(client, schema)).toEqual(sizes);
        expect(await integrityProblems(client, schema)).toEqual(problems);
      } finally {
        client.release();
      }
    });
  },
);
