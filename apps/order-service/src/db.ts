import pg from 'pg';
import { MongoClient, type Collection } from 'mongodb';
import { config } from './config';
import type { OrderView } from './api';
import type { PlacedOrder } from './contract';
import { transactionRetries } from './metrics';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: config.pgPoolMax });
// An idle connection that breaks (Postgres restarted) emits 'error' on the pool; without a handler
// that would end the process. The next query opens a fresh connection.
pool.on('error', () => undefined);
export const mongo = new MongoClient(config.mongoUrl);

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
  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      sku         TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      price_cents INTEGER NOT NULL CHECK (price_cents > 0),
      stock       INTEGER NOT NULL CHECK (stock >= 0)
    );
    CREATE TABLE IF NOT EXISTS orders (
      id               UUID PRIMARY KEY,
      customer_id      UUID NOT NULL,
      status           TEXT NOT NULL CHECK (status IN ('confirmed', 'rejected')),
      total_cents      INTEGER NOT NULL CHECK (total_cents >= 0),
      currency         CHAR(3) NOT NULL,
      rejection_reason TEXT,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS order_lines (
      order_id         UUID NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
      line_no          INTEGER NOT NULL,
      sku              TEXT NOT NULL,
      quantity         INTEGER NOT NULL CHECK (quantity > 0),
      unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents > 0),
      PRIMARY KEY (order_id, line_no)
    );
    -- A customer's orders, newest first (GET /customers/{id}/orders): an index scan, never a sort,
    -- however many orders there are (the volume profile seeds a million).
    CREATE INDEX IF NOT EXISTS orders_customer_recent ON orders (customer_id, created_at DESC, id DESC);
  `);
  // One audit event of each kind per order: a redelivered message cannot add a second one.
  await audit().createIndex({ orderId: 1, event: 1 }, { unique: true, name: 'order_event_unique' });
}

export type Outcome = { kind: 'confirmed' } | { kind: 'rejected'; reason: string } | { kind: 'duplicate' };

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
export async function saveOrder(order: PlacedOrder): Promise<Outcome> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await saveOrderOnce(order);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (!code || !RETRYABLE.has(code) || attempt >= MAX_ATTEMPTS) throw error;
      transactionRetries.add(1, { code });
      // A short random pause, so the two transactions do not collide again straight away.
      await new Promise((resolve) => setTimeout(resolve, 5 + Math.random() * 20 * attempt));
    }
  }
}

async function saveOrderOnce(order: PlacedOrder): Promise<Outcome> {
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
    let reason: string | undefined;
    // Lock product rows in one global order (by SKU). Two orders running at the same time that
    // share products then queue for the first shared row instead of each holding a row the other
    // needs: line order made exactly that deadlock happen once orders ran in parallel (20 Nov 2026).
    const bySku = [...order.lines].sort((a, b) => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0));
    for (const line of bySku) {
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
    await client.query('COMMIT');
    return reason ? { kind: 'rejected', reason } : { kind: 'confirmed' };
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
export const encodeCursor = (createdAt: string, id: string) =>
  Buffer.from(`${createdAt}|${id}`, 'utf8').toString('base64url');

/** undefined for a cursor this service did not write. */
export function decodeCursor(cursor: string): { createdAt: string; id: string } | undefined {
  const [createdAt, id, extra] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (extra !== undefined || !createdAt || !id) return undefined;
  if (Number.isNaN(Date.parse(createdAt)) || !/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  return { createdAt, id };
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
): Promise<{ orders: OrderSummary[]; next?: string }> {
  const rows = await pool.query(
    `SELECT id, status, total_cents, currency, created_at FROM orders
     WHERE customer_id = $1 AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
     ORDER BY created_at DESC, id DESC LIMIT $4`,
    [customerId, after?.createdAt ?? null, after?.id ?? null, limit + 1],
  );
  const page = rows.rows.slice(0, limit).map((r) => ({
    id: r.id as string,
    status: r.status as 'confirmed' | 'rejected',
    totalCents: r.total_cents as number,
    currency: (r.currency as string).trim(),
    createdAt: (r.created_at as Date).toISOString(),
  }));
  const last = page.at(-1);
  return rows.rowCount! > limit && last
    ? { orders: page, next: encodeCursor(last.createdAt, last.id) }
    : { orders: page };
}
