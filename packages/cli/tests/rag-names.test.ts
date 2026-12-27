// `aiqa rag ingest` and `aiqa rag query` (Phase 12, I8): the roadmap's names for rag index and rag
// ask. Only --help is asked for, so nothing is indexed and no model is called.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('rag command names', () => {
  it('takes ingest for index and query for ask', { timeout: 60_000 }, () => {
    // One start of the CLI shows both names: each start loads every command, about ten seconds on a laptop.
    const help = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'packages/cli/src/bin.ts', 'rag', '--help'],
      {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, FORCE_COLOR: '0' },
      },
    );
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain('index|ingest [options]');
    expect(help.stdout).toContain('ask|query [options] <question...>');
  });
});
