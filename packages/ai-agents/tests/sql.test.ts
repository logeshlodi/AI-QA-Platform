// Unit tests for the SQL validation generator and running a generated check.
import { describe, expect, it } from 'vitest';
import { POSTGRES_SCHEMA } from '../../../apps/order-service/src/schema';
import {
  formatSqlChecks,
  MemoryRunLog,
  proposeSqlChecks,
  readOnlyProblem,
  rulesSqlChecks,
  runSqlCheck,
  type SqlCheck,
  type SqlClient,
} from '../src';
import { scriptedModel } from './mock';

const model = (turns: Parameters<typeof scriptedModel>[0]) => ({
  label: 'scripted',
  model: scriptedModel(turns).model,
});

const SPEC = `
test('places an order', async ({ request, db }) => {
  await db.query('INSERT INTO products (sku, name, price_cents, stock) VALUES ($1, $2, $3, $4)', ['SQL-1', "O'Brien mug", 1200, 3]);
  await db.query(\`INSERT INTO products VALUES ('SQL-2', 'Pen', 150, 10)\`);
  const res = await request.post('/orders', { data: { lines: [{ sku: 'SQL-1', quantity: 1 }] } });
  await db.query("UPDATE products SET stock = 9 WHERE sku = 'SQL-1'");
  await db.query('UPDATE products SET stock = stock + 1 WHERE sku = $1', [sku]);
  await db.query('DELETE FROM products WHERE sku = ANY($1)', [ids]);
  await db.query(\`DELETE FROM \${schema}.products\`);
});`;

describe('SQL validation generator', () => {
  it('writes a check for each SQL write it can read, and says which it cannot', () => {
    const { checks, unread } = rulesSqlChecks(SPEC, POSTGRES_SCHEMA);
    expect(checks.map((c) => [c.sql, c.params, c.expect])).toEqual([
      [
        'SELECT sku, name, price_cents, stock FROM products WHERE sku = $1',
        [{ name: 'sku', value: 'SQL-1' }],
        { rows: [{ sku: 'SQL-1', name: "O'Brien mug", price_cents: 1200, stock: 3 }] },
      ],
      [
        'SELECT sku, name, price_cents, stock FROM products WHERE sku = $1',
        [{ name: 'sku', value: 'SQL-2' }],
        { rows: [{ sku: 'SQL-2', name: 'Pen', price_cents: 150, stock: 10 }] },
      ],
      [
        'SELECT stock FROM products WHERE sku = $1',
        [{ name: 'sku', value: 'SQL-1' }],
        { rows: [{ stock: 9 }] },
      ],
    ]);
    expect(unread.map((u) => u.reason)).toEqual([
      'its new values or its row are only known at run time',
      'the row it deletes is only known at run time',
      'its SQL is built at run time',
    ]);
  });

  it('refuses anything but one plain SELECT', () => {
    expect(readOnlyProblem('SELECT status FROM orders WHERE id = $1')).toBeUndefined();
    expect(readOnlyProblem("SELECT 'drop table x; delete' AS words FROM orders")).toBeUndefined();
    expect(readOnlyProblem('SELECT 1; DROP TABLE orders')).toBe('more than one statement');
    expect(readOnlyProblem('WITH x AS (DELETE FROM orders RETURNING *) SELECT * FROM x')).toBe(
      'does not start with SELECT',
    );
    expect(readOnlyProblem('DELETE FROM orders')).toBe('does not start with SELECT');
    expect(readOnlyProblem('SELECT * INTO copy FROM orders')).toBe('uses INTO');
    expect(readOnlyProblem('SELECT * FROM orders FOR SHARE')).toBe('locks rows (FOR UPDATE/SHARE)');
    expect(readOnlyProblem("SELECT set_config('x', 'y', false)")).toBe('calls set_config()');
    expect(readOnlyProblem("SELECT nextval('orders_seq')")).toBe('calls nextval()');
    expect(readOnlyProblem('SELECT 1 /* ; */ -- ;\n')).toBeUndefined();
  });

  it("keeps the model's checks that pass the rule and the schema, and refuses the others", async () => {
    const log = new MemoryRunLog();
    const answer = {
      checks: [
        {
          table: 'orders',
          sql: 'SELECT status FROM orders WHERE id = $1',
          params: [{ name: 'order id' }],
          expectCount: 1,
          why: 'the order the API placed',
        },
        {
          table: 'orders',
          sql: 'DELETE FROM orders WHERE id = $1',
          params: [{ name: 'order id' }],
          expectCount: 0,
          why: 'clean up the order',
        },
        {
          table: 'payments',
          sql: 'SELECT * FROM payments WHERE order_id = $1',
          params: [{ name: 'order id' }],
          expectCount: 1,
          why: 'its payment',
        },
        {
          table: 'order_lines',
          sql: 'SELECT * FROM order_lines WHERE order_id = $1 AND sku = $2',
          params: [{ name: 'order id' }],
          expectCount: 1,
          why: 'its line',
        },
      ],
    };
    const report = await proposeSqlChecks(SPEC, POSTGRES_SCHEMA, {
      model: model([{ answer }]),
      log,
      file: 'orders.spec.ts',
    });
    expect(report.source).toBe('model');
    expect(report.checks.filter((c) => c.source === 'model').map((c) => c.sql)).toEqual([
      'SELECT status FROM orders WHERE id = $1',
    ]);
    expect(report.refused.map((r) => r.reason)).toEqual([
      'does not start with SELECT',
      'payments is not a table of the service',
      '2 placeholders for 1 params',
    ]);
    expect(log.records[0]!.prompt).toBe('sql@1');
    expect(formatSqlChecks(report)).toContain('$1 order id (from the test at run time)');
  });

  it('works with the model off: the rules only', async () => {
    const report = await proposeSqlChecks(SPEC, POSTGRES_SCHEMA);
    expect(report).toMatchObject({ source: 'rules', reason: 'no model configured', refused: [] });
    expect(report.checks).toHaveLength(3);
  });

  describe('running a check', () => {
    const fake = (rows: Record<string, unknown>[]) => {
      const sent: string[] = [];
      const client: SqlClient = {
        query: async (sql) => {
          sent.push(sql);
          return { rows: /^select/i.test(sql) ? rows : [] };
        },
      };
      return { client, sent };
    };
    const check: SqlCheck = {
      id: 'p',
      table: 'products',
      sql: 'SELECT stock FROM products WHERE sku = $1',
      params: [{ name: 'sku', value: 'A' }],
      expect: { rows: [{ stock: 3 }] },
      why: 'x',
      source: 'rules',
    };

    it('runs in a read-only transaction that is always rolled back', async () => {
      const { client, sent } = fake([{ stock: 3 }]);
      expect(await runSqlCheck(client, check)).toMatchObject({ ok: true });
      expect(sent).toEqual(['BEGIN READ ONLY', "SET LOCAL statement_timeout = '5s'", check.sql, 'ROLLBACK']);
    });

    it('says what differs, and fills the values only the test knows', async () => {
      expect(await runSqlCheck(fake([{ stock: '7' }]).client, check)).toMatchObject({
        ok: false,
        problem: 'stock is "7", expected 3',
      });
      const byId = { ...check, params: [{ name: 'order id' }], expect: { count: 1 } };
      await expect(runSqlCheck(fake([]).client, byId)).rejects.toThrow('needs a value for order id');
      expect(await runSqlCheck(fake([{ x: 1 }]).client, byId, { 'order id': 'abc' })).toMatchObject({
        ok: true,
      });
    });

    it('refuses a write before sending anything', async () => {
      const { client, sent } = fake([]);
      await expect(runSqlCheck(client, { ...check, sql: 'UPDATE products SET stock = 1' })).rejects.toThrow(
        'not a read-only SELECT',
      );
      expect(sent).toEqual([]);
    });
  });
});
