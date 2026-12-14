/**
 * Test data management for Postgres: a subset of the live order data, copied into a schema of its
 * own, that tests can change and that is put back exactly as it was between tests.
 *
 * - subset: some customers (named, or picked at random from a seed, so a run can be replayed), all
 *   their orders and order lines, and every product those lines name that exists. Referential
 *   integrity holds by construction: no line without its order, no order without its lines. The
 *   schema itself comes from the order service's own migrations, so it matches the live one.
 * - baseline and reset: a frozen copy of the subset beside it, and one transaction that empties the
 *   working tables and copies the baseline back, so the next test starts from the same rows.
 * - fingerprint: a hash of every row, to show two states are the same data.
 *
 * Customer ids are opaque UUIDs and orders hold no names or addresses, so nothing here needs masking;
 * personal data is masked where it exists (@aiqa/test-data-engine masking).
 */
import { createHash } from 'node:crypto';
import type pg from 'pg';
import { migrateTo } from '../../../apps/order-service/src/migrations';

const TABLES = ['products', 'orders', 'order_lines'] as const;
const NAME = /^[a-z_][a-z0-9_]{0,40}$/;

const checkName = (schema: string) => {
  if (!NAME.test(schema)) throw new Error(`not a plain schema name: ${schema}`);
  return schema;
};

export interface SubsetCounts {
  customers: number;
  orders: number;
  lines: number;
  products: number;
}

export interface SubsetOptions {
  /** These customers; or else `count` of them, picked by `seed`. */
  customerIds?: string[];
  count?: number;
  seed?: number;
  /** Where the live data is (public). */
  source?: string;
}

/** Copies a subset into a new schema `target` (made and migrated here) and returns what it holds. */
export async function subset(db: pg.Pool, target: string, options: SubsetOptions): Promise<SubsetCounts> {
  const schema = checkName(target);
  const source = checkName(options.source ?? 'public');
  const client = await db.connect();
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await migrateTo(client);
    await client.query('BEGIN');
    // The chosen customers: as named, or `count` of them from a starting point fixed by the seed,
    // in customer-id order. That reads the customer index from one point (a few pages), never the
    // whole table: the laptop's database holds the volume profile's million orders, and a full scan
    // there slowed every other suite running beside it.
    const chosen =
      options.customerIds ?? (await pickCustomers(client, source, options.count ?? 10, options.seed ?? 0));
    await client.query(
      `INSERT INTO ${schema}.orders SELECT * FROM ${source}.orders WHERE customer_id = ANY($1::uuid[])`,
      [chosen],
    );
    await client.query(
      `INSERT INTO ${schema}.order_lines
       SELECT l.* FROM ${source}.order_lines l JOIN ${schema}.orders o ON o.id = l.order_id`,
    );
    await client.query(
      `INSERT INTO ${schema}.products
       SELECT p.* FROM ${source}.products p
        WHERE p.sku IN (SELECT DISTINCT sku FROM ${schema}.order_lines)`,
    );
    await client.query('COMMIT');
    return await counts(client, schema);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.query('RESET search_path').catch(() => undefined);
    client.release();
  }
}

/** A UUID-shaped starting point from a seed: the same seed, the same point, the same customers. */
export function startFromSeed(seed: number): string {
  const hex = createHash('sha256').update(String(seed)).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

async function pickCustomers(
  client: Pick<pg.PoolClient, 'query'>,
  source: string,
  count: number,
  seed: number,
): Promise<string[]> {
  const page = (where: string) =>
    client.query<{ customer_id: string }>(
      `SELECT DISTINCT customer_id FROM ${source}.orders WHERE ${where} ORDER BY customer_id LIMIT $2`,
      [startFromSeed(seed), count],
    );
  const from = (await page('customer_id >= $1::uuid')).rows.map((r) => r.customer_id);
  // Near the top of the id range there may be fewer than `count` left: carry on from the bottom.
  const rest =
    from.length < count ? (await page('customer_id < $1::uuid')).rows.map((r) => r.customer_id) : [];
  return [...from, ...rest].slice(0, count);
}

export async function counts(client: Pick<pg.PoolClient, 'query'>, target: string): Promise<SubsetCounts> {
  const schema = checkName(target);
  const { rows } = await client.query<Record<keyof SubsetCounts, string>>(
    `SELECT (SELECT count(DISTINCT customer_id) FROM ${schema}.orders) AS customers,
            (SELECT count(*) FROM ${schema}.orders) AS orders,
            (SELECT count(*) FROM ${schema}.order_lines) AS lines,
            (SELECT count(*) FROM ${schema}.products) AS products`,
  );
  const r = rows[0]!;
  return {
    customers: Number(r.customers),
    orders: Number(r.orders),
    lines: Number(r.lines),
    products: Number(r.products),
  };
}

/**
 * What breaks the subset's integrity, one line each (empty when whole): an order with no lines, a
 * confirmed order whose product was not copied, an order whose total is not its lines' sum.
 */
export async function integrityProblems(
  client: Pick<pg.PoolClient, 'query'>,
  target: string,
): Promise<string[]> {
  const schema = checkName(target);
  const { rows } = await client.query<{ problem: string }>(
    `SELECT 'order ' || o.id || ' has no lines' AS problem
       FROM ${schema}.orders o WHERE NOT EXISTS (SELECT 1 FROM ${schema}.order_lines l WHERE l.order_id = o.id)
     UNION ALL
     SELECT 'confirmed order ' || l.order_id || ' names product ' || l.sku || ', which was not copied'
       FROM ${schema}.order_lines l JOIN ${schema}.orders o ON o.id = l.order_id
      WHERE o.status = 'confirmed' AND NOT EXISTS (SELECT 1 FROM ${schema}.products p WHERE p.sku = l.sku)
     UNION ALL
     SELECT 'order ' || o.id || ' totals ' || o.total_cents || ' but its lines add up to ' || sum(l.quantity * l.unit_price_cents)
       FROM ${schema}.orders o JOIN ${schema}.order_lines l ON l.order_id = o.id
      GROUP BY o.id, o.total_cents HAVING o.total_cents <> sum(l.quantity * l.unit_price_cents)
     ORDER BY 1`,
  );
  return rows.map((r) => r.problem);
}

/** A hash of every row of the subset's tables, in a fixed order: equal hashes, equal data. */
export async function fingerprint(client: Pick<pg.PoolClient, 'query'>, target: string): Promise<string> {
  const schema = checkName(target);
  const parts: string[] = [];
  for (const table of TABLES) {
    const { rows } = await client.query<{ h: string | null }>(
      `SELECT md5(string_agg(t::text, '|' ORDER BY t::text)) AS h FROM ${schema}.${table} t`,
    );
    parts.push(`${table}:${rows[0]?.h ?? 'empty'}`);
  }
  return parts.join(' ');
}

/** Freezes the subset as it is now, in `<schema>_baseline`, for reset to copy back. */
export async function baseline(db: pg.Pool, target: string): Promise<void> {
  const schema = checkName(target);
  const frozen = checkName(`${schema}_baseline`);
  await db.query(`DROP SCHEMA IF EXISTS ${frozen} CASCADE; CREATE SCHEMA ${frozen}`);
  for (const table of TABLES) await db.query(`CREATE TABLE ${frozen}.${table} AS TABLE ${schema}.${table}`);
}

/**
 * Puts the subset back to its baseline in one transaction: the working tables emptied and refilled
 * from the frozen copy. Fast for a subset (hundreds of rows), and nothing outside the schema moves.
 */
export async function reset(db: pg.Pool, target: string): Promise<void> {
  const schema = checkName(target);
  const frozen = `${schema}_baseline`;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(`TRUNCATE ${schema}.order_lines, ${schema}.orders, ${schema}.products`);
    // Parents before children, as the foreign key from order_lines to orders needs.
    for (const table of ['products', 'orders', 'order_lines'])
      await client.query(`INSERT INTO ${schema}.${table} SELECT * FROM ${frozen}.${table}`);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Removes the subset and its baseline. */
export async function dropSubset(db: pg.Pool, target: string): Promise<void> {
  const schema = checkName(target);
  await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE; DROP SCHEMA IF EXISTS ${schema}_baseline CASCADE`);
}
