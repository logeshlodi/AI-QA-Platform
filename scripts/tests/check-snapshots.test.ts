// Unit tests for check-snapshots.mjs: the snapshot lint and the snapshots changed on a branch.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain ESM script with no type declarations
import { changedSnapshots, isSnapshot, LIMITS, problemsIn } from '../check-snapshots.mjs';

const check = problemsIn as (file: string, text: string, isFixed?: (v: string) => boolean) => string[];

describe('snapshot lint', () => {
  it('knows a snapshot file from any other', () => {
    expect(isSnapshot('packages/cli/tests/__snapshots__/snapshots.test.ts.snap')).toBe(true);
    expect(isSnapshot('packages/data-framework/tests/__snapshots__/http/x.spec.ts/order.json')).toBe(true);
    expect(isSnapshot('packages/x/tests/__snapshots__/page.png')).toBe(false);
    expect(isSnapshot('packages/x/src/snapshots.ts')).toBe(false);
  });

  it('passes a small, redacted snapshot', () => {
    expect(check('a.snap', 'exports[`order 1`] = `\n{ "id": "<uuid>", "at": "<timestamp>" }\n`;\n')).toEqual(
      [],
    );
  });

  it('refuses an oversized file and an over-long entry', () => {
    expect(check('big.json', 'x'.repeat(LIMITS.fileBytes + 1))[0]).toMatch(
      /is 20 KB \(limit 20 KB\): too large to review/,
    );
    const long = Array.from({ length: LIMITS.entryLines + 5 }, (_, i) => `line ${i}`).join('\n');
    expect(check('long.snap', `exports[\`report\`] = \`\n${long}\n\`;\n`)[0]).toMatch(
      /"report" is 157 lines \(limit 150\)/,
    );
  });

  it('refuses a UUID, an ISO timestamp or a JWT left in, unless the source itself holds that value', () => {
    const uuid = '7d1c5a8e-3f2b-4c6d-9e8a-1b2c3d4e5f60';
    expect(check('a.json', `{"id":"${uuid}"}`)[0]).toMatch(/holds a UUID \(7d1c5a8e/);
    expect(check('a.json', '{"at":"2026-12-13T10:00:00.123Z"}')[0]).toMatch(/holds a ISO timestamp/);
    // A made-up token ({"alg":"RS256"}, subject "test", signature "signature-value"), joined here so
    // the secret scanners do not read it as a real one.
    const jwt = ['eyJhbGciOiJSUzI1NiJ9', 'eyJzdWIiOiJ0ZXN0In0', 'c2lnbmF0dXJlLXZhbHVl'].join('.');
    expect(check('a.json', `{"t":"${jwt}"}`)[0]).toMatch(/holds a JWT/);
    expect(check('prompt.txt', `UUIDs like ${uuid}`, (v) => v === uuid)).toEqual([]);
  });
});

describe('snapshots changed on a branch', () => {
  let repo: string;
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('lists only the snapshot files the branch changed', () => {
    repo = mkdtempSync(path.join(tmpdir(), 'aiqa-snapshots-'));
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.test');
    git('config', 'user.name', 'test');
    mkdirSync(path.join(repo, 'tests/__snapshots__'), { recursive: true });
    writeFileSync(path.join(repo, 'tests/__snapshots__/a.snap'), 'one');
    writeFileSync(path.join(repo, 'src.ts'), 'one');
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    git('checkout', '-q', '-b', 'branch');
    writeFileSync(path.join(repo, 'tests/__snapshots__/a.snap'), 'two');
    writeFileSync(path.join(repo, 'src.ts'), 'two');
    git('commit', '-q', '-am', 'change');
    expect(changedSnapshots(repo, 'main')).toEqual(['tests/__snapshots__/a.snap']);
  });
});
