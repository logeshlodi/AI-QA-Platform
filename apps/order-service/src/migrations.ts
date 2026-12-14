/**
 * Applies the numbered migrations (schema.ts) up or down to a target version, recording each in
 * schema_migrations. All of one run happens in a single transaction, since Postgres can roll back
 * DDL: a migration that fails leaves the database as it was, never half-migrated. An advisory lock
 * makes a second replica starting at the same moment wait, then find nothing left to do.
 */
import type pg from 'pg';
import { MIGRATIONS, type Migration } from './schema';

/** Any number for the lock, the same in every replica: "aiqa" as ASCII. */
const LOCK = 0x61697161;

export const LATEST = MIGRATIONS.at(-1)!.id;

export interface MigrationRun {
  from: number;
  to: number;
  applied: number[];
  reverted: number[];
}

type Client = Pick<pg.PoolClient, 'query'>;

/** The migrations to run, in order, to go from version `from` to `to` (pure, for unit tests). */
export function plan(
  from: number,
  to: number,
  migrations: readonly Migration[] = MIGRATIONS,
): { direction: 'up' | 'down'; migration: Migration }[] {
  if (to > from)
    return migrations
      .filter((m) => m.id > from && m.id <= to)
      .map((migration) => ({ direction: 'up', migration }));
  return migrations
    .filter((m) => m.id <= from && m.id > to)
    .reverse()
    .map((migration) => ({ direction: 'down', migration }));
}

/**
 * Brings the database the client is connected to (its search_path) to version `target`: LATEST by
 * default, 0 for empty. The client must not be inside a transaction: this opens and ends its own.
 */
export async function migrateTo(
  client: Client,
  target: number = LATEST,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<MigrationRun> {
  if (!Number.isInteger(target) || target < 0 || target > (migrations.at(-1)?.id ?? 0))
    throw new Error(`migrateTo: no version ${target} (0 to ${migrations.at(-1)?.id ?? 0})`);
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      id         INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query<{ v: number | null }>('SELECT max(id) AS v FROM schema_migrations');
    const from = rows[0]?.v ?? 0;
    const run: MigrationRun = { from, to: target, applied: [], reverted: [] };
    for (const step of plan(from, target, migrations)) {
      await client.query(step.direction === 'up' ? step.migration.up : step.migration.down);
      if (step.direction === 'up') {
        await client.query('INSERT INTO schema_migrations (id, name) VALUES ($1, $2)', [
          step.migration.id,
          step.migration.name,
        ]);
        run.applied.push(step.migration.id);
      } else {
        await client.query('DELETE FROM schema_migrations WHERE id = $1', [step.migration.id]);
        run.reverted.push(step.migration.id);
      }
    }
    await client.query('COMMIT');
    return run;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
