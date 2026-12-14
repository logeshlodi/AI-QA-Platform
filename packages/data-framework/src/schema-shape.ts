/**
 * What a Postgres schema looks like, for comparing two of them: the tables it has, and each table's
 * columns, constraints and indexes, in a stable order, with the schema's own name taken out of the
 * definitions (so a scratch schema and public compare equal when they match).
 */
import type pg from 'pg';

export interface SchemaShape {
  tables: string[];
  columns: Record<string, unknown>[];
  constraints: Record<string, unknown>[];
  indexes: Record<string, unknown>[];
}

/** `tables`: only these (all of the schema's when omitted). */
export async function schemaShape(
  client: Pick<pg.PoolClient, 'query'>,
  schema: string,
  tables?: string[],
): Promise<SchemaShape> {
  const only = tables ?? null;
  const listed = await client.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = $1 AND table_type = 'BASE TABLE' AND ($2::text[] IS NULL OR table_name = ANY($2))
      ORDER BY 1`,
    [schema, only],
  );
  const columns = await client.query(
    `SELECT table_name, column_name, data_type, is_nullable,
            regexp_replace(column_default, '\\m${schema}\\.', '', 'g') AS column_default
       FROM information_schema.columns
      WHERE table_schema = $1 AND ($2::text[] IS NULL OR table_name = ANY($2))
      ORDER BY table_name, column_name`,
    [schema, only],
  );
  const constraints = await client.query(
    `SELECT rel.relname AS table_name, con.contype, pg_get_constraintdef(con.oid) AS definition
       FROM pg_constraint con
       JOIN pg_class rel ON rel.oid = con.conrelid
       JOIN pg_namespace ns ON ns.oid = rel.relnamespace
      WHERE ns.nspname = $1 AND ($2::text[] IS NULL OR rel.relname = ANY($2))
      ORDER BY 1, 2, 3`,
    [schema, only],
  );
  const indexes = await client.query(
    `SELECT tablename, indexname, regexp_replace(indexdef, ' ON \\S+\\.', ' ON ') AS definition
       FROM pg_indexes
      WHERE schemaname = $1 AND ($2::text[] IS NULL OR tablename = ANY($2))
      ORDER BY 1, 2`,
    [schema, only],
  );
  const bare = (rows: Record<string, unknown>[]) =>
    rows.map((row) => ({ ...row, definition: String(row.definition).replaceAll(`${schema}.`, '') }));
  return {
    tables: listed.rows.map((r) => r.table_name),
    columns: columns.rows,
    constraints: bare(constraints.rows),
    indexes: bare(indexes.rows),
  };
}

/** Runs `work` on a client whose search_path is a new, empty schema, and drops the schema after. */
export async function inScratchSchema<T>(
  db: pg.Pool,
  work: (client: pg.PoolClient, schema: string) => Promise<T>,
): Promise<T> {
  const schema = `scratch_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const client = await db.connect();
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    return await work(client, schema);
  } finally {
    await client.query('RESET search_path').catch(() => undefined);
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => undefined);
    client.release();
  }
}
