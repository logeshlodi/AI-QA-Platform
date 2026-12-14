import { LATEST, migrateTo } from '../../../../apps/order-service/src/migrations';
import { MIGRATIONS, POSTGRES_SCHEMA } from '../../../../apps/order-service/src/schema';
import { inScratchSchema, schemaShape } from '../../src/schema-shape';
import { expect, test } from '../../src/fixtures';

// The order service's numbered migrations (apps/order-service/src/schema.ts, migrations.ts), up and
// down against the stack's real Postgres, each test in a scratch schema of its own that is dropped
// afterwards: the shared tables are never touched.

const ORDER_TABLES = ['products', 'orders', 'order_lines', 'outbox'];

test.describe(
  'Postgres: migrations up and down',
  { tag: ['@postgres', '@regression', '@team-orders'] },
  () => {
    test('up from empty gives the same schema the service runs on, and a second run does nothing', async ({
      db,
    }) => {
      await inScratchSchema(db, async (client, schema) => {
        expect(await migrateTo(client)).toEqual({
          from: 0,
          to: LATEST,
          applied: MIGRATIONS.map((m) => m.id),
          reverted: [],
        });
        // The live database (public) was migrated by the running service: same tables, same shape.
        expect(await schemaShape(client, schema, ORDER_TABLES)).toEqual(
          await schemaShape(client, 'public', ORDER_TABLES),
        );
        expect(await migrateTo(client)).toEqual({ from: LATEST, to: LATEST, applied: [], reverted: [] });
        const { rows } = await client.query('SELECT id, name FROM schema_migrations ORDER BY id');
        expect(rows).toEqual(MIGRATIONS.map((m) => ({ id: m.id, name: m.name })));
      });
    });

    test('each migration goes down and up again to exactly the same schema', async ({ db }) => {
      await inScratchSchema(db, async (client, schema) => {
        await migrateTo(client);
        const latest = await schemaShape(client, schema);
        // Down to just below each migration, then up to the latest again: every down is undone exactly.
        for (const m of [...MIGRATIONS].reverse()) {
          await migrateTo(client, m.id - 1);
          await migrateTo(client, LATEST);
          expect(await schemaShape(client, schema), `down below ${m.id} (${m.name}) and up again`).toEqual(
            latest,
          );
        }
        expect(await schemaShape(client, schema)).toEqual(latest);
      });
    });

    test('down one step removes only that step, and the data the earlier ones hold stays', async ({ db }) => {
      await inScratchSchema(db, async (client, schema) => {
        await migrateTo(client);
        await client.query(
          `INSERT INTO products (sku, name, price_cents, stock) VALUES ('MIG-1', 'Mug', 1200, 3)`,
        );
        expect(await migrateTo(client, LATEST - 1)).toMatchObject({ reverted: [LATEST] });
        expect((await schemaShape(client, schema)).tables).not.toContain('outbox');
        expect((await client.query('SELECT sku, stock FROM products')).rows).toEqual([
          { sku: 'MIG-1', stock: 3 },
        ]);
        expect(await migrateTo(client, 0)).toMatchObject({ reverted: [1] });
        expect((await schemaShape(client, schema)).tables).toEqual(['schema_migrations']);
      });
    });

    test('a migration that fails leaves the database exactly as it was', async ({ db }) => {
      await inScratchSchema(db, async (client, schema) => {
        await migrateTo(client, 1);
        const before = await schemaShape(client, schema);
        const broken = [
          ...MIGRATIONS.slice(0, 1),
          { id: 2, name: 'broken', up: 'CREATE TABLE half (x int); SELECT 1/0;', down: '' },
        ];
        await expect(migrateTo(client, 2, broken)).rejects.toThrow(/division by zero/);
        expect(await schemaShape(client, schema)).toEqual(before);
        expect((await client.query('SELECT max(id) AS v FROM schema_migrations')).rows[0].v).toBe(1);
      });
    });

    test('POSTGRES_SCHEMA is still every up in order, for the specs that apply it whole', () => {
      expect(POSTGRES_SCHEMA).toBe(MIGRATIONS.map((m) => m.up).join('\n'));
    });
  },
);
