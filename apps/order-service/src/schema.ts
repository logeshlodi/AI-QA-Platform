/**
 * The order service's Postgres schema, as numbered migrations, each with an up and a down
 * (migrations.ts applies them and records each in schema_migrations). Every up is safe to run again
 * on a database that already has it, so a database made before migrations were numbered is brought
 * under them by simply running them. POSTGRES_SCHEMA is every up in order: the data suite applies it
 * to the live database and to an empty schema (migrations.spec.ts). This module has no imports, so
 * tests can read it without opening any connection.
 */
export interface Migration {
  id: number;
  name: string;
  up: string;
  down: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    id: 1,
    name: 'orders, order lines and products',
    up: `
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
`,
    // Lines first: they reference orders.
    down: `
  DROP TABLE IF EXISTS order_lines;
  DROP TABLE IF EXISTS orders;
  DROP TABLE IF EXISTS products;
`,
  },
  {
    id: 2,
    name: 'transactional outbox',
    up: `
  -- The transactional outbox (outbox.ts): every announcement of a decided order is a row written in
  -- the order's own transaction, sent afterwards by the relay.
  CREATE TABLE IF NOT EXISTS outbox (
    id              BIGSERIAL PRIMARY KEY,
    kind            TEXT NOT NULL CHECK (kind IN ('kafka', 'rabbit', 'payment-void')),
    payload         JSONB NOT NULL,
    headers         JSONB NOT NULL DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_until   TIMESTAMPTZ,
    sent_at         TIMESTAMPTZ,
    failed_at       TIMESTAMPTZ,
    last_error      TEXT,
    CHECK (sent_at IS NULL OR failed_at IS NULL)
  );
  -- The relay reads only what is still to send: a small partial index, however long the table grows.
  CREATE INDEX IF NOT EXISTS outbox_pending ON outbox (id) WHERE sent_at IS NULL AND failed_at IS NULL;
`,
    down: `
  DROP TABLE IF EXISTS outbox;
`,
  },
];

export const POSTGRES_SCHEMA = MIGRATIONS.map((m) => m.up).join('\n');

/**
 * One page of a customer's orders, newest first, starting after a cursor ($2, $3) when there is
 * one. The data suite checks its plan reads orders_customer_recent and never sorts.
 */
// A customer's orders a page at a time, newest first, optionally only one status ($5, NULL for all).
// cursor_at is created_at to the microsecond, as Postgres keeps it: a cursor cut to milliseconds (as
// JavaScript's Date is) skipped orders stored in the same millisecond as a page's last one, and made
// the oldest-first list return that last order again, forever (found by http-features.spec.ts).
// The status is a filter on the index range, not a second index: a customer has few orders per page.
export const CUSTOMER_ORDERS_PAGE = `SELECT id, status, total_cents, currency, created_at,
       to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at FROM orders
     WHERE customer_id = $1 AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
       AND ($5::text IS NULL OR status = $5::text)
     ORDER BY created_at DESC, id DESC LIMIT $4`;
/** The same, oldest first: the same index read backwards, so still no sort step. */
export const CUSTOMER_ORDERS_PAGE_OLDEST = `SELECT id, status, total_cents, currency, created_at,
       to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at FROM orders
     WHERE customer_id = $1 AND ($2::timestamptz IS NULL OR (created_at, id) > ($2::timestamptz, $3::uuid))
       AND ($5::text IS NULL OR status = $5::text)
     ORDER BY created_at ASC, id ASC LIMIT $4`;
