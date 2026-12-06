// The heal store's details that the contract tests in repository.test.ts do not pin down: where the
// files go, the fallback when SQLite cannot open, the SQLite settings that let parallel workers
// write, and old stores. Added after mutation testing found these lines unguarded (store/ at 65 %).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createHealRepository, JsonHealRepository, SqliteHealRepository, type HealEvent } from '../src';
import { fingerprint } from './helpers';

const dirs: string[] = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-store-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

type Db = {
  prepare(sql: string): { get(): Record<string, unknown>; all(): Record<string, unknown>[] };
  exec(sql: string): void;
  close(): void;
};
const openDb = (file: string): Db =>
  new (createRequire(__filename)('node:sqlite') as { DatabaseSync: new (f: string) => Db }).DatabaseSync(
    file,
  );

const sqliteAvailable = (() => {
  try {
    new SqliteHealRepository(path.join(tempDir(), 'probe.db')).close();
    return true;
  } catch {
    return false;
  }
})();

const event: HealEvent = {
  locatorKey: 'Cart.checkout',
  testId: 'spec-1',
  failedSelector: "locator('#checkout')",
  strategy: 'role-and-name',
  score: 0.9,
  outcome: 'healed',
  createdAt: '2026-12-02T00:00:00.000Z',
};

describe('createHealRepository: which store', () => {
  it('json when asked, whatever this Node supports', () => {
    expect(createHealRepository(tempDir(), 'json')).toBeInstanceOf(JsonHealRepository);
  });

  it.runIf(sqliteAvailable)('auto and sqlite give SQLite in history.db when it opens', () => {
    const dir = tempDir();
    const auto = createHealRepository(dir);
    expect(auto.kind).toBe('sqlite');
    auto.close();
    expect(fs.existsSync(path.join(dir, 'history.db'))).toBe(true);
    const asked = createHealRepository(tempDir(), 'sqlite');
    expect(asked.kind).toBe('sqlite');
    asked.close();
  });

  it('when SQLite cannot open: auto falls back to JSON, an explicit sqlite request fails', () => {
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, 'history.db')); // a folder where the database file should be
    expect(createHealRepository(dir, 'auto').kind).toBe('json');
    expect(() => createHealRepository(dir, 'sqlite')).toThrow();
  });
});

describe('JsonHealRepository files', () => {
  it('one file per locator, named by the first 16 hex of its SHA-1, under fingerprints/ (created)', () => {
    const dir = path.join(tempDir(), 'deep', 'store');
    const repo = new JsonHealRepository(dir);
    repo.saveFingerprint(fingerprint({ locatorKey: 'Cart.checkout' }));
    const name = `${createHash('sha1').update('Cart.checkout').digest('hex').slice(0, 16)}.json`;
    expect(fs.readdirSync(path.join(dir, 'fingerprints'))).toEqual([name]); // no temp file left behind
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'fingerprints', name), 'utf8')).locatorKey).toBe(
      'Cart.checkout',
    );
  });

  it('events: none before the first, blank lines skipped, close is harmless', () => {
    const dir = tempDir();
    const repo = new JsonHealRepository(dir);
    expect(repo.listEvents()).toEqual([]);
    repo.recordEvent(event);
    fs.appendFileSync(path.join(dir, 'heal-events.jsonl'), '\n\n');
    repo.recordEvent({ ...event, testId: 'spec-2' });
    expect(repo.listEvents().map((e) => e.testId)).toEqual(['spec-1', 'spec-2']);
    expect(() => repo.close()).not.toThrow();
  });
});

describe.runIf(sqliteAvailable)('SqliteHealRepository settings and old stores', () => {
  it('creates missing folders, uses WAL so parallel workers can write, and both tables exist', () => {
    const file = path.join(tempDir(), 'a', 'b', 'history.db');
    new SqliteHealRepository(file).close();
    const db = openDb(file);
    expect(db.prepare('PRAGMA journal_mode').get().journal_mode).toBe('wal');
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => r.name);
    expect(tables).toEqual(['heal_event', 'locator_fingerprint']);
    db.close();
  });

  it('adds the suggestion column to a store made before it existed, once', () => {
    const file = path.join(tempDir(), 'old.db');
    const old = openDb(file);
    old.exec(`CREATE TABLE heal_event (id INTEGER PRIMARY KEY, test_id TEXT NOT NULL, locator_key TEXT NOT NULL,
      failed_selector TEXT NOT NULL, healed_selector TEXT, strategy TEXT NOT NULL, score REAL NOT NULL,
      outcome TEXT NOT NULL, created_at TEXT NOT NULL)`);
    old.close();
    const repo = new SqliteHealRepository(file);
    repo.recordEvent({ ...event, suggestion: "page.getByRole('button', { name: 'Checkout' })" });
    repo.close();
    const again = new SqliteHealRepository(file); // a second open must not add it twice
    expect(again.listEvents()[0]!.suggestion).toBe("page.getByRole('button', { name: 'Checkout' })");
    again.close();
  });

  it('reads NULL text columns as empty strings and a missing context as empty', () => {
    const file = path.join(tempDir(), 'h.db');
    const repo = new SqliteHealRepository(file);
    repo.saveFingerprint({ ...fingerprint({ locatorKey: 'K' }), context: undefined as unknown as string });
    repo.close();
    const db = openDb(file);
    db.exec("UPDATE locator_fingerprint SET role = NULL, tag = NULL WHERE locator_key = 'K'");
    db.close();
    const back = new SqliteHealRepository(file);
    const fp = back.getFingerprint('K')!;
    expect([fp.role, fp.tag, fp.context]).toEqual(['', '', '']);
    expect(back.getFingerprint('missing')).toBeUndefined();
    back.close();
  });

  it('after close the store is unusable', () => {
    const repo = new SqliteHealRepository(path.join(tempDir(), 'c.db'));
    repo.close();
    expect(() => repo.listEvents()).toThrow();
  });
});
