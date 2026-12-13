import type pg from 'pg';
import {
  CUSTOMER_ORDERS_PAGE,
  CUSTOMER_ORDERS_PAGE_OLDEST,
  POSTGRES_SCHEMA,
} from '../../../../apps/order-service/src/schema';
import { expect, test } from '../../src/fixtures';

// The order service applies its schema every time it starts (apps/order-service/src/schema.ts).
// These checks run that same schema again, and into an empty Postgres schema, each inside a
// transaction that is always rolled back, so the shared database is never changed.

/**
 * Runs the work in a transaction that is always rolled back, on one snapshot (REPEATABLE READ): the
 * other suites keep committing orders meanwhile, and under the default READ COMMITTED a count taken
 * before and after the work saw theirs too (137, then 139).
 */
async function inRollback<T>(db: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    return await work(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

/** Columns, constraints and indexes of the order tables in one Postgres schema, in a stable order. */
async function shapeOf(client: pg.PoolClient, schema: string) {
  const columns = await client.query(
    `SELECT table_name, column_name, data_type, is_nullable, column_default
       FROM information_schema.columns
      WHERE table_schema = $1 AND table_name IN ('products', 'orders', 'order_lines')
      ORDER BY table_name, column_name`,
    [schema],
  );
  const constraints = await client.query(
    `SELECT rel.relname AS table_name, con.contype, pg_get_constraintdef(con.oid) AS definition
       FROM pg_constraint con
       JOIN pg_class rel ON rel.oid = con.conrelid
       JOIN pg_namespace ns ON ns.oid = rel.relnamespace
      WHERE ns.nspname = $1 AND rel.relname IN ('products', 'orders', 'order_lines')
      ORDER BY 1, 2, 3`,
    [schema],
  );
  const indexes = await client.query(
    `SELECT tablename, indexname, regexp_replace(indexdef, ' ON \\S+\\.', ' ON ') AS definition
       FROM pg_indexes
      WHERE schemaname = $1 AND tablename IN ('products', 'orders', 'order_lines')
      ORDER BY 1, 2`,
    [schema],
  );
  // A definition names another schema's table in full and its own schema's table bare, depending on
  // the search path; dropping this schema's prefix lets two schemas be compared.
  const bare = (rows: Record<string, unknown>[]) =>
    rows.map((row) => ({ ...row, definition: String(row.definition).replaceAll(`${schema}.`, '') }));
  return { columns: columns.rows, constraints: bare(constraints.rows), indexes: bare(indexes.rows) };
}

/** Every node type in an EXPLAIN (FORMAT JSON) plan, with the index each scan used. */
function planNodes(plan: Record<string, unknown>): { type: string; index?: string }[] {
  const here = { type: String(plan['Node Type']), index: plan['Index Name'] as string | undefined };
  const children = (plan.Plans as Record<string, unknown>[] | undefined) ?? [];
  return [here, ...children.flatMap(planNodes)];
}

test.describe(
  'Postgres: migrations and query plans',
  { tag: ['@postgres', '@regression', '@team-orders'] },
  () => {
    test('applying the schema again to the live database changes nothing and loses no rows', async ({
      db,
    }) => {
      await inRollback(db, async (client) => {
        const before = await shapeOf(client, 'public');
        const orders = (await client.query<{ n: string }>('SELECT count(*) AS n FROM orders')).rows[0]?.n;
        await client.query(POSTGRES_SCHEMA);
        expect(await shapeOf(client, 'public')).toEqual(before);
        expect((await client.query<{ n: string }>('SELECT count(*) AS n FROM orders')).rows[0]?.n).toBe(
          orders,
        );
      });
    });

    test('an empty database gets exactly the schema the live one has', async ({ db, seed }) => {
      const fresh = `migration_check_${Math.abs(seed)}`;
      await inRollback(db, async (client) => {
        await client.query(`CREATE SCHEMA ${fresh}`);
        // Unqualified names in the schema (and its foreign key) now resolve to the new, empty schema.
        await client.query(`SET LOCAL search_path TO ${fresh}`);
        await client.query(POSTGRES_SCHEMA);
        expect(await shapeOf(client, fresh)).toEqual(await shapeOf(client, 'public'));
      });
    });

    for (const [name, query, status] of [
      ['newest first', CUSTOMER_ORDERS_PAGE, null],
      ['oldest first (the index read backwards)', CUSTOMER_ORDERS_PAGE_OLDEST, null],
      ['newest first, one status only', CUSTOMER_ORDERS_PAGE, 'rejected'],
    ] as const)
      test(`a customer's orders are read from their index, ${name}, with no sort step`, async ({ db }) => {
        const plan = await inRollback(db, async (client) => {
          // The test database holds few orders, so Postgres would rightly read the whole table, or
          // collect the matching rows through a bitmap of the index and sort them afterwards. Turning
          // both off asks whether the index can answer the query at all, and in what order.
          await client.query('SET LOCAL enable_seqscan = off');
          await client.query('SET LOCAL enable_bitmapscan = off');
          const { rows } = await client.query<{ 'QUERY PLAN': [{ Plan: Record<string, unknown> }] }>(
            `EXPLAIN (FORMAT JSON) ${query}`,
            [crypto.randomUUID(), null, null, 21, status],
          );
          return rows[0]!['QUERY PLAN'][0].Plan;
        });
        const nodes = planNodes(plan);
        expect(nodes.map((n) => n.index).filter(Boolean)).toContain('orders_customer_recent');
        expect(
          nodes.map((n) => n.type),
          'the index gives the order, so nothing is sorted',
        ).not.toContain('Sort');
      });
  },
);
