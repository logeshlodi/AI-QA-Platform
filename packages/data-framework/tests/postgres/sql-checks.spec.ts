import { readOnlyProblem, rulesSqlChecks, runSqlCheck } from '@aiqa/ai-agents';
import { migrateTo } from '../../../../apps/order-service/src/migrations';
import { POSTGRES_SCHEMA } from '../../../../apps/order-service/src/schema';
import { inScratchSchema } from '../../src/schema-shape';
import { expect, test } from '../../src/fixtures';

// The SQL validation generator (Phase 12, I6) against the stack's real Postgres, in a scratch schema
// of its own that is dropped afterwards: the checks it writes for a test's writes pass on the right
// data and catch a planted wrong write, and a check can only ever read.

/** A data test's writes, as the generator reads them from its source. */
const WRITES = `
await db.query('INSERT INTO products (sku, name, price_cents, stock) VALUES ($1, $2, $3, $4)', ['SQLCHK-1', 'Check mug', 1500, 4]);
await db.query("UPDATE products SET stock = 3 WHERE sku = 'SQLCHK-1'");
await db.query('DELETE FROM products WHERE sku = $1', ['SQLCHK-2']);
`;

test.describe('Postgres: generated SQL checks', { tag: ['@postgres', '@regression', '@team-orders'] }, () => {
  test('pass on the right writes and catch a planted wrong one', async ({ db }) => {
    const { checks, unread } = rulesSqlChecks(WRITES, POSTGRES_SCHEMA);
    expect(unread).toEqual([]);
    expect(checks.map((c) => c.sql)).toEqual([
      'SELECT sku, name, price_cents, stock FROM products WHERE sku = $1',
      'SELECT stock FROM products WHERE sku = $1',
      'SELECT count(*)::int AS n FROM products WHERE sku = $1',
    ]);
    const [inserted, updated, deleted] = checks;
    await inScratchSchema(db, async (client) => {
      await migrateTo(client);
      // The test's writes, each followed by its check.
      await client.query('INSERT INTO products (sku, name, price_cents, stock) VALUES ($1, $2, $3, $4)', [
        'SQLCHK-1',
        'Check mug',
        1500,
        4,
      ]);
      expect(await runSqlCheck(client, inserted!)).toMatchObject({ ok: true });
      await client.query("UPDATE products SET stock = 3 WHERE sku = 'SQLCHK-1'");
      expect(await runSqlCheck(client, updated!)).toMatchObject({ ok: true });
      await client.query(`INSERT INTO products VALUES ('SQLCHK-2', 'Gone', 100, 1)`);
      await client.query('DELETE FROM products WHERE sku = $1', ['SQLCHK-2']);
      expect(await runSqlCheck(client, deleted!)).toMatchObject({ ok: true });

      // A planted wrong write: the stock the test meant to set is not what is stored.
      await client.query("UPDATE products SET stock = 7 WHERE sku = 'SQLCHK-1'");
      expect(await runSqlCheck(client, updated!)).toMatchObject({
        ok: false,
        problem: 'stock is 7, expected 3',
      });
      await client.query(`INSERT INTO products VALUES ('SQLCHK-2', 'Back', 100, 1)`);
      expect(await runSqlCheck(client, deleted!)).toMatchObject({
        ok: false,
        problem: 'expected 0 row(s), found 1',
      });
    });
  });

  test('a check only reads: a write is refused before it is sent, and the transaction is read-only', async ({
    db,
  }) => {
    await inScratchSchema(db, async (client) => {
      await migrateTo(client);
      const write = {
        id: 'w',
        table: 'products',
        sql: "DELETE FROM products WHERE sku = 'x'",
        params: [],
        expect: { count: 0 },
        why: 'x',
        source: 'model' as const,
      };
      await expect(runSqlCheck(client, write)).rejects.toThrow('not a read-only SELECT');
      // The transaction a check runs in refuses writes too, whatever got past the rule.
      await client.query('BEGIN READ ONLY');
      await expect(client.query(`INSERT INTO products VALUES ('RO-1', 'No', 100, 1)`)).rejects.toThrow(
        /read-only transaction/,
      );
      await client.query('ROLLBACK');
      expect(readOnlyProblem('SELECT pg_sleep(30)')).toBe('calls pg_sleep()');
    });
  });
});
