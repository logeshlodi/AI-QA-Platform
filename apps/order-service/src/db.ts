// The order service's Postgres connection pool, which survives a connection that breaks while idle.
import pg from 'pg';
import { MongoClient, type Collection } from 'mongodb';
import { config } from './config';
import type { OrderView } from './api';
import type { PlacedOrder } from './contract';
import { transactionRetries } from './metrics';
import { enabled as tracingEnabled, traceMongoCommands } from './tracing';
import { enqueue, type OutboxEntry } from './outbox';
import { migrateTo } from './migrations';
import { CUSTOMER_ORDERS_PAGE, CUSTOMER_ORDERS_PAGE_OLDEST } from './schema';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: config.pgPoolMax });
// An idle connection that breaks (Postgres restarted) emits 'error' on the pool; without a handler
// that would end the process. The next query opens a fresh connection.
pool.on('error', () => undefined);
// With tracing on, the driver reports each command so tracing.ts can turn it into a span.
export const mongo = new MongoClient(config.mongoUrl, { monitorCommands: tracingEnabled });
traceMongoCommands(mongo);

export interface AuditEvent {
  orderId: string;
  event: 'received' | 'confirmed' | 'rejected';
  detail?: string;
  at: Date;
}
export const audit = (): Collection<AuditEvent> =>
  mongo.db(config.mongoDb).collection<AuditEvent>('order_audit');

/** Schema is created by the service at start-up; tests read it, they never create it. */
export async function migrate(): Promise<void> {
  // Up to the latest numbered migration (migrations.ts), on one connection: the run is one transaction.
  const client = await pool.connect();
  try {
    await migrateTo(client);
  } finally {
    client.release();
  }
  // One audit event of each kind per order: a redelivered message cannot add a second one.
  await audit().createIndex({ orderId: 1, event: 1 }, { unique: true, name: 'order_event_unique' });
}

export type Outcome = { kind: 'confirmed' } | { kind: 'rejected'; reason: string } | { kind: 'duplicate' };
export type Decision = Exclude<Outcome, { kind: 'duplicate' }>;

export interface SaveOptions {
  /** Already refused before stock was looked at (the payment was declined): stored as rejected, no stock moves. */
  rejectedBecause?: string;
  /** The announcements of the decision, written to the outbox in the same transaction (not for a duplicate). */
  effects?: (decision: Decision) => OutboxEntry[];
}

/** Postgres codes for "this transaction lost a lock race; running it again will work". */
const RETRYABLE = new Set(['40P01', '40001']); // deadlock_detected, serialization_failure
const MAX_ATTEMPTS = 3;

/**
 * Stores the order and reserves stock in one transaction. A duplicate message (same order id)
 * changes nothing. If any line cannot be reserved, no stock moves and the order is kept as rejected.
 *
 * Retried when Postgres aborts it to break a deadlock: the whole transaction rolled back, so running
 * it again is safe. Reserving stock in SKU order (below) should make that rare; this is the backstop.
 */
export async function saveOrder(order: PlacedOrder, options: SaveOptions = {}): Promise<Outcome> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await saveOrderOnce(order, options);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (!code || !RETRYABLE.has(code) || attempt >= MAX_ATTEMPTS) throw error;
      transactionRetries.add(1, { code });
      // A short random pause, so the two transactions do not collide again straight away.
      await new Promise((resolve) => setTimeout(resolve, 5 + Math.random() * 20 * attempt));
    }
  }
}

async function saveOrderOnce(order: PlacedOrder, options: SaveOptions): Promise<Outcome> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO orders (id, customer_id, status, total_cents, currency)
       VALUES ($1, $2, 'confirmed', $3, $4) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [order.id, order.customerId, order.totalCents, order.currency],
    );
    if (inserted.rowCount === 0) {
      await client.query('ROLLBACK');
      return { kind: 'duplicate' };
    }
    for (const [i, line] of order.lines.entries()) {
      await client.query(
        'INSERT INTO order_lines (order_id, line_no, sku, quantity, unit_price_cents) VALUES ($1, $2, $3, $4, $5)',
        [order.id, i + 1, line.sku, line.quantity, line.unitPriceCents],
      );
    }

    await client.query('SAVEPOINT reserve');
    let reason: string | undefined = options.rejectedBecause;
    // Lock product rows in one global order (by SKU). Two orders running at the same time that
    // share products then queue for the first shared row instead of each holding a row the other
    // needs: line order made exactly that deadlock happen once orders ran in parallel (20 Nov 2026).
    const bySku = [...order.lines].sort((a, b) => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0));
    for (const line of reason ? [] : bySku) {
      const reserved = await client.query(
        'UPDATE products SET stock = stock - $2 WHERE sku = $1 AND stock >= $2 RETURNING stock',
        [line.sku, line.quantity],
      );
      if (reserved.rowCount === 0) {
        const known = await client.query('SELECT stock FROM products WHERE sku = $1', [line.sku]);
        reason =
          known.rowCount === 0
            ? `unknown sku ${line.sku}`
            : `insufficient stock for ${line.sku}: wanted ${line.quantity}, have ${known.rows[0].stock}`;
        break;
      }
    }
    if (reason) {
      await client.query('ROLLBACK TO SAVEPOINT reserve');
      await client.query(`UPDATE orders SET status = 'rejected', rejection_reason = $2 WHERE id = $1`, [
        order.id,
        reason,
      ]);
    }
    const decision: Decision = reason ? { kind: 'rejected', reason } : { kind: 'confirmed' };
    if (options.effects) await enqueue(client, options.effects(decision));
    await client.query('COMMIT');
    return decision;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Audit writes are idempotent: the unique index turns a redelivery into a no-op. */
export async function recordAudit(event: Omit<AuditEvent, 'at'>): Promise<void> {
  try {
    await audit().insertOne({ ...event, at: new Date() });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error; // 11000 = duplicate key
  }
}

/** One order with its lines, as both APIs return it; undefined when there is none. */
export async function readOrder(id: string): Promise<OrderView | undefined> {
  const order = await pool.query(
    'SELECT id, customer_id, status, total_cents, currency, rejection_reason FROM orders WHERE id = $1',
    [id],
  );
  if (order.rowCount === 0) return undefined;
  const lines = await pool.query(
    'SELECT sku, quantity, unit_price_cents FROM order_lines WHERE order_id = $1 ORDER BY line_no',
    [id],
  );
  const o = order.rows[0];
  return {
    id: o.id,
    customerId: o.customer_id,
    status: o.status,
    totalCents: o.total_cents,
    currency: o.currency.trim(),
    rejectionReason: o.rejection_reason,
    lines: lines.rows.map((l) => ({ sku: l.sku, quantity: l.quantity, unitPriceCents: l.unit_price_cents })),
  };
}

export interface OrderSummary {
  id: string;
  status: 'confirmed' | 'rejected';
  totalCents: number;
  currency: string;
  createdAt: string;
}

/** Where the next page starts: the last order of this page, as an opaque string. */
/** A cursor holds where the page ended and which way the list runs, so it cannot be used the other way. */
export const encodeCursor = (createdAt: string, id: string, oldestFirst = false) =>
  Buffer.from(oldestFirst ? `${createdAt}|${id}|asc` : `${createdAt}|${id}`, 'utf8').toString('base64url');

/** undefined for a cursor this service did not write. */
export function decodeCursor(
  cursor: string,
): { createdAt: string; id: string; oldestFirst: boolean } | undefined {
  const [createdAt, id, direction, extra] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (extra !== undefined || !createdAt || !id) return undefined;
  if (direction !== undefined && direction !== 'asc') return undefined;
  if (Number.isNaN(Date.parse(createdAt)) || !/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  return { createdAt, id, oldestFirst: direction === 'asc' };
}

/**
 * One page of a customer's orders, newest first. Keyset pagination: the page after a cursor is a
 * range read on orders_customer_recent, as fast on page 5,000 as on page 1 (OFFSET would read and
 * throw away every earlier row).
 */
export async function listCustomerOrders(
  customerId: string,
  limit: number,
  after?: { createdAt: string; id: string },
  { status, oldestFirst = false }: { status?: 'confirmed' | 'rejected'; oldestFirst?: boolean } = {},
): Promise<{ orders: OrderSummary[]; next?: string }> {
  const rows = await pool.query(oldestFirst ? CUSTOMER_ORDERS_PAGE_OLDEST : CUSTOMER_ORDERS_PAGE, [
    customerId,
    after?.createdAt ?? null,
    after?.id ?? null,
    limit + 1,
    status ?? null,
  ]);
  const page = rows.rows.slice(0, limit).map((r) => ({
    id: r.id as string,
    status: r.status as 'confirmed' | 'rejected',
    totalCents: r.total_cents as number,
    currency: (r.currency as string).trim(),
    createdAt: (r.created_at as Date).toISOString(),
  }));
  const last = page.at(-1);
  return rows.rowCount! > limit && last
    ? { orders: page, next: encodeCursor(rows.rows[limit - 1].cursor_at as string, last.id, oldestFirst) }
    : { orders: page };
}

export interface ProductRow {
  sku: string;
  name: string;
  priceCents: number;
  stock: number;
}

const productOf = (r: { sku: string; name: string; price_cents: number; stock: number }): ProductRow => ({
  sku: r.sku,
  name: r.name,
  priceCents: r.price_cents,
  stock: r.stock,
});

export async function readProduct(sku: string): Promise<ProductRow | undefined> {
  const { rows } = await pool.query('SELECT sku, name, price_cents, stock FROM products WHERE sku = $1', [
    sku,
  ]);
  return rows[0] ? productOf(rows[0]) : undefined;
}

/** Products by SKU, the first `limit` of them (GraphQL's products(first)). */
export async function listProducts(limit: number): Promise<ProductRow[]> {
  const { rows } = await pool.query(
    'SELECT sku, name, price_cents, stock FROM products ORDER BY sku LIMIT $1',
    [limit],
  );
  return rows.map(productOf);
}

export type ProductWrite =
  | { kind: 'written'; created: boolean; product: ProductRow }
  | { kind: 'precondition-failed'; reason: string };

/**
 * Creates or replaces a product, under the caller's preconditions (optimistic locking):
 * - `ifMatch`: only if the product exists and `matches(its current ETag)`; the row is locked while
 *   that is checked and written, so two writers holding the same ETag cannot both succeed.
 * - `createOnly` (If-None-Match: *): only if there is no such product yet; the insert itself decides,
 *   so two creators racing cannot both succeed either.
 */
export async function writeProduct(
  product: ProductRow,
  {
    ifMatch,
    createOnly,
  }: { ifMatch?: (current: ProductRow | undefined) => boolean; createOnly?: boolean } = {},
): Promise<ProductWrite> {
  const values = [product.sku, product.name, product.priceCents, product.stock];
  if (createOnly) {
    const inserted = await pool.query(
      `INSERT INTO products (sku, name, price_cents, stock) VALUES ($1, $2, $3, $4) ON CONFLICT (sku) DO NOTHING`,
      values,
    );
    return inserted.rowCount === 1
      ? { kind: 'written', created: true, product }
      : { kind: 'precondition-failed', reason: 'the product already exists (If-None-Match: *)' };
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (ifMatch) {
      const { rows } = await client.query(
        'SELECT sku, name, price_cents, stock FROM products WHERE sku = $1 FOR UPDATE',
        [product.sku],
      );
      if (!ifMatch(rows[0] ? productOf(rows[0]) : undefined)) {
        await client.query('ROLLBACK');
        return {
          kind: 'precondition-failed',
          reason: rows[0]
            ? 'the product changed since that ETag was read (If-Match)'
            : 'there is no such product to replace (If-Match)',
        };
      }
    }
    const saved = await client.query(
      `INSERT INTO products (sku, name, price_cents, stock) VALUES ($1, $2, $3, $4)
       ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, price_cents = EXCLUDED.price_cents, stock = EXCLUDED.stock
       RETURNING (xmax = 0) AS created`,
      values,
    );
    await client.query('COMMIT');
    return { kind: 'written', created: saved.rows[0].created as boolean, product };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Creates or replaces many products in one transaction: all of them, or (on an error) none. */
export async function importProducts(products: ProductRow[]): Promise<{ created: number; updated: number }> {
  const client = await pool.connect();
  let created = 0;
  try {
    await client.query('BEGIN');
    for (const p of products) {
      const saved = await client.query(
        `INSERT INTO products (sku, name, price_cents, stock) VALUES ($1, $2, $3, $4)
         ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, price_cents = EXCLUDED.price_cents, stock = EXCLUDED.stock
         RETURNING (xmax = 0) AS created`,
        [p.sku, p.name, p.priceCents, p.stock],
      );
      if (saved.rows[0].created) created++;
    }
    await client.query('COMMIT');
    return { created, updated: products.length - created };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
