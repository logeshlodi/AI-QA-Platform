import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { DEFAULT_PRODUCT } from '../products';
import type { AttemptStatus, StoredRun } from '../types';
import type { RunRepository } from './repository';

/** The two history tables from the plan's data design. `project` on test_run holds the suite name. */
export const RUN_SCHEMA = `
CREATE TABLE IF NOT EXISTS test_run (
  id TEXT PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT,
  git_sha TEXT, branch TEXT, environment TEXT NOT NULL, project TEXT NOT NULL, pipeline TEXT,
  product TEXT NOT NULL DEFAULT 'ai-qa-platform'
);
CREATE TABLE IF NOT EXISTS test_result (
  run_id TEXT NOT NULL REFERENCES test_run(id), test_id TEXT NOT NULL, retry INTEGER NOT NULL,
  title TEXT NOT NULL, file TEXT NOT NULL, status TEXT NOT NULL, duration_ms INTEGER NOT NULL,
  error_message TEXT, failure_category TEXT, project TEXT NOT NULL DEFAULT '', metrics TEXT,
  PRIMARY KEY (run_id, test_id, retry)
);
CREATE INDEX IF NOT EXISTS test_result_by_test ON test_result (test_id);
`;

// Minimal shape of node:sqlite that we use; loaded with require() so the package
// still loads on Node versions where the module is behind a flag.
interface Statement {
  run(...params: unknown[]): unknown;
  all(...params: unknown[]): Record<string, unknown>[];
}
interface Database {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const optional = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

function parseMetrics(value: unknown): Record<string, number> | undefined {
  if (typeof value !== 'string' || value === '') return undefined;
  try {
    return JSON.parse(value) as Record<string, number>;
  } catch {
    return undefined;
  }
}

/** SQLite store on Node's built-in driver: one file, queryable with any SQLite tool. */
export class SqliteRunRepository implements RunRepository {
  readonly kind = 'sqlite';
  private readonly db: Database;

  /** `readOnly` opens an existing database without creating or changing anything (for readers). */
  constructor(file: string, options: { readOnly?: boolean } = {}) {
    const sqlite = createRequire(__filename)('node:sqlite') as {
      DatabaseSync: new (file: string, options?: { readOnly?: boolean }) => Database;
    };
    if (options.readOnly) {
      this.db = new sqlite.DatabaseSync(file, { readOnly: true });
      return;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new sqlite.DatabaseSync(file);
    // Rollback journal, not WAL: a WAL database cannot be read without write access to its folder
    // (readers must create a shared-memory file), and history is often read by another user, e.g.
    // the CI runner reading what a root container wrote. One writer (the reporter) needs no WAL.
    // Setting it also converts a database created in WAL mode by an earlier version.
    this.db.exec('PRAGMA journal_mode = DELETE; PRAGMA busy_timeout = 5000;');
    this.db.exec(RUN_SCHEMA);
    // A database created before the reporter existed has test_result without `project`.
    const columns = this.db.prepare('PRAGMA table_info(test_result)').all();
    if (!columns.some((column) => column.name === 'project')) {
      this.db.exec("ALTER TABLE test_result ADD COLUMN project TEXT NOT NULL DEFAULT ''");
    }
    // ...and before performance metrics were recorded (JSON text, one object per attempt).
    if (!columns.some((column) => column.name === 'metrics')) {
      this.db.exec('ALTER TABLE test_result ADD COLUMN metrics TEXT');
    }
    // ...and before each attempt's Playwright trace was recorded (for the triage agent).
    if (!columns.some((column) => column.name === 'trace_path')) {
      this.db.exec('ALTER TABLE test_result ADD COLUMN trace_path TEXT');
    }
    // ...and before the CI system that ran each run was recorded (for the KPI page).
    if (
      !this.db
        .prepare('PRAGMA table_info(test_run)')
        .all()
        .some((column) => column.name === 'pipeline')
    ) {
      this.db.exec('ALTER TABLE test_run ADD COLUMN pipeline TEXT');
    }
    // ...and before runs carried their product: every earlier run belongs to the default one.
    if (
      !this.db
        .prepare('PRAGMA table_info(test_run)')
        .all()
        .some((column) => column.name === 'product')
    ) {
      this.db.exec(`ALTER TABLE test_run ADD COLUMN product TEXT NOT NULL DEFAULT '${DEFAULT_PRODUCT}'`);
    }
  }

  saveRun({ run, results }: StoredRun): void {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM test_result WHERE run_id = ?').run(run.id);
      this.db
        .prepare(
          'INSERT OR REPLACE INTO test_run (id, started_at, finished_at, git_sha, branch, environment, project, pipeline, product) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(
          run.id,
          run.startedAt,
          run.finishedAt,
          run.gitSha ?? null,
          run.branch ?? null,
          run.environment,
          run.suite,
          run.pipeline ?? null,
          run.product || DEFAULT_PRODUCT,
        );
      const insert = this.db.prepare(
        'INSERT INTO test_result (run_id, test_id, retry, title, file, status, duration_ms, error_message, failure_category, project, metrics, trace_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const r of results) {
        insert.run(
          run.id,
          r.testId,
          r.retry,
          r.title,
          r.file,
          r.status,
          Math.round(r.durationMs),
          r.errorMessage ?? null,
          r.failureCategory ?? null,
          r.project,
          r.metrics ? JSON.stringify(r.metrics) : null,
          r.tracePath ?? null,
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  listRuns(limit = 50): StoredRun[] {
    const runs = this.db
      .prepare('SELECT * FROM (SELECT * FROM test_run ORDER BY started_at DESC LIMIT ?) ORDER BY started_at')
      .all(limit);
    const results = this.db.prepare('SELECT * FROM test_result WHERE run_id = ? ORDER BY test_id, retry');
    return runs.map((row) => ({
      run: {
        id: text(row.id),
        suite: text(row.project),
        startedAt: text(row.started_at),
        finishedAt: text(row.finished_at),
        environment: text(row.environment),
        gitSha: optional(row.git_sha),
        branch: optional(row.branch),
        ...(optional(row.pipeline) ? { pipeline: optional(row.pipeline) } : {}),
        // A database read-only and older than products has no column: those runs are the default product's.
        product: optional(row.product) ?? DEFAULT_PRODUCT,
      },
      results: results.all(text(row.id)).map((r) => ({
        runId: text(r.run_id),
        testId: text(r.test_id),
        retry: Number(r.retry),
        title: text(r.title),
        file: text(r.file),
        project: text(r.project),
        status: text(r.status) as AttemptStatus,
        durationMs: Number(r.duration_ms),
        errorMessage: optional(r.error_message),
        failureCategory: optional(r.failure_category),
        metrics: parseMetrics(r.metrics),
        ...(optional(r.trace_path) ? { tracePath: optional(r.trace_path) } : {}),
      })),
    }));
  }

  close(): void {
    this.db.close();
  }
}
