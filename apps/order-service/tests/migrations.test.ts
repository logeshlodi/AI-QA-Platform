import { describe, expect, it } from 'vitest';
import { LATEST, migrateTo, plan } from '../src/migrations';
import { MIGRATIONS, POSTGRES_SCHEMA, type Migration } from '../src/schema';

// The migration runner's rules with a recording client; the data suite runs the real migrations up
// and down against Postgres (packages/data-framework/tests/postgres/migrations-up-down.spec.ts).

const three: Migration[] = [1, 2, 3].map((id) => ({
  id,
  name: `m${id}`,
  up: `up ${id}`,
  down: `down ${id}`,
}));

/** A client that records every statement and answers `version` for the current one. */
function recorder(version: number, failOn?: string) {
  const sql: string[] = [];
  return {
    sql,
    query: async (text: string) => {
      sql.push(text.trim().split('\n')[0]!.trim());
      if (failOn && text === failOn) throw new Error('boom');
      return { rows: text.startsWith('SELECT max(id)') ? [{ v: version || null }] : [] };
    },
  };
}

describe('plan', () => {
  it('goes up in order and down in reverse, only through the versions between', () => {
    expect(plan(0, 3, three).map((s) => `${s.direction} ${s.migration.id}`)).toEqual([
      'up 1',
      'up 2',
      'up 3',
    ]);
    expect(plan(3, 1, three).map((s) => `${s.direction} ${s.migration.id}`)).toEqual(['down 3', 'down 2']);
    expect(plan(2, 2, three)).toEqual([]);
  });
});

describe('migrateTo', () => {
  it('runs the plan in one transaction under the lock, recording each step', async () => {
    const client = recorder(1);
    expect(await migrateTo(client as never, 3, three)).toEqual({
      from: 1,
      to: 3,
      applied: [2, 3],
      reverted: [],
    });
    expect(client.sql[0]).toBe('BEGIN');
    expect(client.sql[1]).toBe('SELECT pg_advisory_xact_lock($1)');
    expect(client.sql.filter((s) => s.startsWith('up') || s.startsWith('INSERT'))).toEqual([
      'up 2',
      'INSERT INTO schema_migrations (id, name) VALUES ($1, $2)',
      'up 3',
      'INSERT INTO schema_migrations (id, name) VALUES ($1, $2)',
    ]);
    expect(client.sql.at(-1)).toBe('COMMIT');
  });

  it('rolls everything back when a step fails, so the database is never half-migrated', async () => {
    const client = recorder(0, 'up 2');
    await expect(migrateTo(client as never, 3, three)).rejects.toThrow('boom');
    expect(client.sql.at(-1)).toBe('ROLLBACK');
    expect(client.sql).not.toContain('COMMIT');
  });

  it('refuses a version that does not exist', async () => {
    await expect(migrateTo(recorder(0) as never, 4, three)).rejects.toThrow('no version 4 (0 to 3)');
  });

  it('the real list: numbered 1, 2, … with every up in POSTGRES_SCHEMA and a down for each', () => {
    expect(MIGRATIONS.map((m) => m.id)).toEqual(MIGRATIONS.map((_, i) => i + 1));
    expect(LATEST).toBe(MIGRATIONS.length);
    for (const m of MIGRATIONS) {
      expect(POSTGRES_SCHEMA).toContain(m.up);
      expect(m.down).toMatch(/DROP TABLE IF EXISTS/);
    }
  });
});
