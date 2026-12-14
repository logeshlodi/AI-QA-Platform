import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type TestContext } from 'vitest';
import type { PlacedOrder } from '../../src/contract';
import { createOrderFlow, type OrderFlow } from '../../src/order-flow';
import { InMemoryShop, Outbox, ports } from './in-memory';

// The order flow as a component: the service's own code and its real Postgres, in a throwaway
// container (Testcontainers), with its neighbours stubbed (Kafka, RabbitMQ and the audit store are
// the in-memory stand-ins of in-memory.ts). What the in-memory shop cannot show is shown here: the
// real transaction, the real row locks, the real outbox rows, against the real schema.
//
// Needs Docker. Where there is none (a cloud workspace), the tests skip; on CI, where there must be,
// a missing Docker fails instead of skipping quietly.

let container: StartedPostgreSqlContainer | undefined;
let db: typeof import('../../src/db') | undefined;
let unavailable: string | undefined;

beforeAll(async () => {
  try {
    container = await new PostgreSqlContainer('postgres:17-alpine').start();
  } catch (error) {
    unavailable = (error as Error).message.split('\n')[0];
    if (process.env.CI) throw new Error(`Docker is needed for these tests on CI: ${unavailable}`);
    return;
  }
  // db.ts reads its connection from the environment when it is first imported: point it at the
  // container, and the metrics exporter it pulls in at a free port, then import it.
  process.env.DATABASE_URL = container.getConnectionUri();
  process.env.METRICS_PORT = '0';
  // config.ts was already read through order-flow's import at the top, with the default
  // localhost:5432. A fresh module graph makes db.ts read the container's address instead.
  vi.resetModules();
  db = await import('../../src/db');
  const client = await db.pool.connect();
  try {
    const { migrateTo } = await import('../../src/migrations');
    await migrateTo(client);
  } finally {
    client.release();
  }
}, 180_000);

afterAll(async () => {
  await db?.pool.end();
  await container?.stop();
});

const needsPostgres = (ctx: TestContext) => {
  if (unavailable) ctx.skip(`no Docker here: ${unavailable}`);
  return db!;
};

const CUSTOMER = '6a3c1e8e-2f4b-4d8a-9b1c-1f0e2d3c4b5a';
const order = (lines: PlacedOrder['lines']): PlacedOrder => ({
  id: crypto.randomUUID(),
  customerId: CUSTOMER,
  currency: 'USD',
  totalCents: lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0),
  lines,
});

let flow: OrderFlow;
let out: Outbox;

beforeEach(async () => {
  if (!db) return;
  await db.pool.query('TRUNCATE outbox, order_lines, orders, products');
  await db.pool.query(
    `INSERT INTO products (sku, name, price_cents, stock) VALUES ('MUG-01', 'Mug', 1200, 5), ('TEE-02', 'Tee', 2500, 1)`,
  );
  out = new Outbox();
  // The in-memory ports, with the real saveOrder in place of the in-memory shop's.
  flow = createOrderFlow({
    ...ports(new InMemoryShop({}), out),
    saveOrder: (o, options) => db!.saveOrder(o, options),
  });
});

const stockOf = async (sku: string) =>
  (await db!.pool.query<{ stock: number }>('SELECT stock FROM products WHERE sku = $1', [sku])).rows[0]
    ?.stock;
const outboxKinds = async (orderId: string) =>
  (
    await db!.pool.query<{ kind: string }>(
      `SELECT kind FROM outbox WHERE payload->>'key' = $1 OR payload->>'messageId' = $1 ORDER BY id`,
      [orderId],
    )
  ).rows.map((r) => r.kind);

describe('order flow on a real Postgres', () => {
  it('a confirmed order is stored with its lines, takes its stock, and writes its events to the outbox', async (ctx) => {
    const store = needsPostgres(ctx);
    const placed = order([{ sku: 'MUG-01', quantity: 2, unitPriceCents: 1200 }]);
    await flow.handle(JSON.stringify(placed), placed.id);
    expect(await store.readOrder(placed.id)).toMatchObject({
      id: placed.id,
      status: 'confirmed',
      totalCents: 2400,
    });
    expect(await stockOf('MUG-01')).toBe(3);
    expect(await outboxKinds(placed.id)).toEqual(['kafka', 'rabbit']);
  });

  it('an order the stock cannot fill is rejected, moves no stock, and still announces its decision', async (ctx) => {
    needsPostgres(ctx);
    const placed = order([
      { sku: 'MUG-01', quantity: 1, unitPriceCents: 1200 },
      { sku: 'TEE-02', quantity: 2, unitPriceCents: 2500 },
    ]);
    await flow.handle(JSON.stringify(placed), placed.id);
    expect(await stockOf('MUG-01')).toBe(5); // the first line's reservation was rolled back too
    expect(await stockOf('TEE-02')).toBe(1);
    expect(await outboxKinds(placed.id)).toEqual(['kafka', 'rabbit']);
  });

  it('a redelivered order is a duplicate: no second reservation and no second announcement', async (ctx) => {
    needsPostgres(ctx);
    const placed = order([{ sku: 'MUG-01', quantity: 1, unitPriceCents: 1200 }]);
    await flow.handle(JSON.stringify(placed), placed.id);
    await flow.handle(JSON.stringify(placed), placed.id);
    expect(await stockOf('MUG-01')).toBe(4);
    expect(await outboxKinds(placed.id)).toEqual(['kafka', 'rabbit']);
  });

  it('two orders racing for the last item: real row locks let exactly one through', async (ctx) => {
    const store = needsPostgres(ctx);
    const racing = [1, 2].map(() => order([{ sku: 'TEE-02', quantity: 1, unitPriceCents: 2500 }]));
    await Promise.all(racing.map((o) => flow.handle(JSON.stringify(o), o.id)));
    const statuses = await Promise.all(racing.map(async (o) => (await store.readOrder(o.id))?.status));
    expect(statuses.sort()).toEqual(['confirmed', 'rejected']);
    expect(await stockOf('TEE-02')).toBe(0);
  });
});
