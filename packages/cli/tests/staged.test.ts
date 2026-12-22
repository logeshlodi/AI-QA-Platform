// Unit tests for review --staged: only staged files, read as the next commit will record them.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stagedFiles } from '../src/commands/select';

const temps: string[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) fs.rmSync(t, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
};

describe('review --staged: what the next commit records', () => {
  it('lists only staged files and reads their staged content, not the working tree', () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'staged-'));
    temps.push(repo);
    git(repo, 'init', '-q');
    git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'start');
    fs.writeFileSync(path.join(repo, 'a.spec.ts'), "test('staged version', () => {});\n");
    fs.writeFileSync(path.join(repo, 'b.spec.ts'), 'not staged\n');
    git(repo, 'add', 'a.spec.ts');
    fs.writeFileSync(path.join(repo, 'a.spec.ts'), "test('edited after git add', () => {});\n");

    const staged = stagedFiles(repo);
    expect(staged.files).toEqual(['a.spec.ts']);
    expect(staged.content('a.spec.ts')).toContain('staged version');
  });
});
