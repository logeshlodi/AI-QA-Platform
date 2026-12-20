// `aiqa rag ingest` and `aiqa rag query` (Phase 12, I8): the roadmap's names for rag index and rag
// ask. Only --help is asked for, so nothing is indexed and no model is called.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const help = (...args: string[]) =>
  spawnSync(process.execPath, ['--import', 'tsx', 'packages/cli/src/bin.ts', ...args, '--help'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0' },
  });

describe('rag command names', () => {
  it('takes ingest for index and query for ask', { timeout: 60_000 }, () => {
    const ingest = help('rag', 'ingest');
    expect(ingest.status, ingest.stderr).toBe(0);
    expect(ingest.stdout).toContain('Usage: aiqa rag index|ingest [options]');
    const query = help('rag', 'query');
    expect(query.status, query.stderr).toBe(0);
    expect(query.stdout).toContain('Usage: aiqa rag ask|query [options] <question...>');
  });
});
