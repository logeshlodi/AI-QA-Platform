import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createRunRepository, openRunHistory, SqliteRunRepository } from '../src';
import { run } from './helpers';

// Upgrading keeps run history. Each earlier history schema (one per upgrade step in
// src/store/sqlite.ts) is rebuilt here with a run in it; opening it with today's code must keep that
// run, add what is new, and leave a database that today's reader and writer both use. When the
// schema changes again, add the outgoing one to the end of this list.

const SCHEMAS: { name: string; sql: string; row: string }[] = [
  {
    name: 'the first history database (before project, metrics, traces and pipelines)',
    sql: `CREATE TABLE test_run (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT,
            git_sha TEXT, branch TEXT, environment TEXT NOT NULL, project TEXT NOT NULL);
          CREATE TABLE test_result (run_id TEXT NOT NULL, test_id TEXT NOT NULL, retry INTEGER NOT NULL,
            title TEXT NOT NULL, file TEXT NOT NULL, status TEXT NOT NULL, duration_ms INTEGER NOT NULL,
            error_message TEXT, failure_category TEXT, PRIMARY KEY (run_id, test_id, retry));`,
    row: `INSERT INTO test_result VALUES ('old', 'a', 0, 'test a', 'tests/a.spec.ts', 'failed', 1200, 'Error: a broke', 'test');`,
  },
  {
    name: 'with the browser project on each result',
    sql: `CREATE TABLE test_run (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT,
            git_sha TEXT, branch TEXT, environment TEXT NOT NULL, project TEXT NOT NULL);
          CREATE TABLE test_result (run_id TEXT NOT NULL, test_id TEXT NOT NULL, retry INTEGER NOT NULL,
            title TEXT NOT NULL, file TEXT NOT NULL, status TEXT NOT NULL, duration_ms INTEGER NOT NULL,
            error_message TEXT, failure_category TEXT, project TEXT NOT NULL DEFAULT '',
            PRIMARY KEY (run_id, test_id, retry));`,
    row: `INSERT INTO test_result VALUES ('old', 'a', 0, 'test a', 'tests/a.spec.ts', 'failed', 1200, 'Error: a broke', 'test', 'chromium');`,
  },
  {
    name: 'with performance metrics',
    sql: `CREATE TABLE test_run (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT,
            git_sha TEXT, branch TEXT, environment TEXT NOT NULL, project TEXT NOT NULL);
          CREATE TABLE test_result (run_id TEXT NOT NULL, test_id TEXT NOT NULL, retry INTEGER NOT NULL,
            title TEXT NOT NULL, file TEXT NOT NULL, status TEXT NOT NULL, duration_ms INTEGER NOT NULL,
            error_message TEXT, failure_category TEXT, project TEXT NOT NULL DEFAULT '', metrics TEXT,
            PRIMARY KEY (run_id, test_id, retry));`,
    row: `INSERT INTO test_result VALUES ('old', 'a', 0, 'test a', 'tests/a.spec.ts', 'failed', 1200, 'Error: a broke', 'test', 'chromium', '{"lcp_ms":900}');`,
  },
  {
    name: 'with trace paths (before pipelines)',
    sql: `CREATE TABLE test_run (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT,
            git_sha TEXT, branch TEXT, environment TEXT NOT NULL, project TEXT NOT NULL);
          CREATE TABLE test_result (run_id TEXT NOT NULL, test_id TEXT NOT NULL, retry INTEGER NOT NULL,
            title TEXT NOT NULL, file TEXT NOT NULL, status TEXT NOT NULL, duration_ms INTEGER NOT NULL,
            error_message TEXT, failure_category TEXT, project TEXT NOT NULL DEFAULT '', metrics TEXT,
            trace_path TEXT, PRIMARY KEY (run_id, test_id, retry));`,
    row: `INSERT INTO test_result VALUES ('old', 'a', 0, 'test a', 'tests/a.spec.ts', 'failed', 1200, 'Error: a broke', 'test', 'chromium', '{"lcp_ms":900}', 'traces/a.zip');`,
  },
];

const dirs: string[] = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-upgrade-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

type Sqlite = { DatabaseSync: new (file: string) => { exec(sql: string): void; close(): void } };
const sqlite = (() => {
  try {
    return createRequire(__filename)('node:sqlite') as Sqlite;
  } catch {
    return undefined;
  }
})();

describe('upgrading the SQLite history', () => {
  for (const schema of SCHEMAS) {
    it.skipIf(!sqlite)(`keeps the runs of ${schema.name}`, () => {
      const dir = tempDir();
      const file = path.join(dir, 'history.db');
      const old = new sqlite!.DatabaseSync(file);
      old.exec(schema.sql);
      old.exec(`INSERT INTO test_run (id, started_at, finished_at, git_sha, branch, environment, project)
                VALUES ('old', '2026-10-01T00:00:00.000Z', '2026-10-01T00:05:00.000Z', 'abc1234', 'main', 'ci', 'ui')`);
      old.exec(schema.row);
      old.close();

      // Today's writer opens it (twice: a second start must not try to add the columns again).
      new SqliteRunRepository(file).close();
      const writer = createRunRepository(dir);
      const fresh = run({ b: ['passed'] });
      writer.saveRun({ ...fresh, run: { ...fresh.run, pipeline: 'GitHub Actions' } });
      writer.close();

      const reader = openRunHistory(dir);
      const [kept, added] = reader.listRuns();
      reader.close();
      expect(kept?.run).toMatchObject({
        id: 'old',
        suite: 'ui',
        gitSha: 'abc1234',
        branch: 'main',
        environment: 'ci',
      });
      expect(kept?.run.pipeline).toBeUndefined();
      expect(kept?.results).toEqual([
        expect.objectContaining({
          testId: 'a',
          status: 'failed',
          durationMs: 1200,
          errorMessage: 'Error: a broke',
        }),
      ]);
      expect(added?.run).toMatchObject({ id: fresh.run.id, pipeline: 'GitHub Actions' });
      expect(added?.results.map((r) => r.testId)).toEqual(['b']);
    });
  }
});

describe('upgrading the JSON history', () => {
  it('reads a run file written before pipelines, projects and metrics, beside a new one', () => {
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, 'runs'));
    const oldRun = {
      run: {
        id: 'old',
        suite: 'api',
        startedAt: '2026-09-01T00:00:00.000Z',
        finishedAt: '2026-09-01T00:01:00.000Z',
        environment: 'local',
      },
      results: [
        {
          runId: 'old',
          testId: 'a',
          retry: 0,
          title: 'test a',
          file: 'tests/a.spec.ts',
          status: 'passed',
          durationMs: 50,
        },
      ],
    };
    fs.writeFileSync(path.join(dir, 'runs', '2026-09-01T00-00-00-000Z_old.json'), JSON.stringify(oldRun));

    const writer = createRunRepository(dir, 'json');
    const fresh = run({ b: ['passed'] });
    writer.saveRun(fresh);
    writer.close();

    const reader = openRunHistory(dir);
    expect(reader.listRuns().map((r) => r.run.id)).toEqual(['old', fresh.run.id]);
    expect(reader.listRuns()[0]).toEqual(oldRun);
    reader.close();
  });
});
