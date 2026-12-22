// Unit tests for aiqa release check: go when every gate passed, no-go on a red gate.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRunRepository, type ResultRecord, type StoredRun } from '@aiqa/reporting-engine';
import { afterEach, describe, expect, it } from 'vitest';
import { releaseName, runReleaseCheck } from '../src/commands/release';

const today = new Date().toISOString().slice(0, 10);

const stored = (id: string, suite: string, statuses: ResultRecord['status'][]): StoredRun => ({
  run: {
    id,
    suite,
    startedAt: `${today}T00:00:00.000Z`,
    finishedAt: `${today}T00:01:00.000Z`,
    environment: 'ci',
  },
  results: statuses.map((status, i) => ({
    runId: id,
    testId: `${id}-${i}`,
    retry: 0,
    title: `test ${i}`,
    file: 'a.spec.ts',
    project: 'chromium',
    status,
    durationMs: 10,
  })),
});

let root = '';
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function repoWith(...runs: StoredRun[]): string {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-release-cli-'));
  fs.writeFileSync(path.join(root, 'quarantine.json'), JSON.stringify({ tests: [] }));
  const repo = createRunRepository(path.join(root, '.aiqa', 'history'), 'json');
  for (const r of runs) repo.saveRun(r);
  repo.close();
  return root;
}

const check = (dir: string, extra: { strict?: boolean; json?: boolean } = {}) =>
  runReleaseCheck(
    {
      root: dir,
      historyDir: path.join(dir, '.aiqa', 'history'),
      quarantineFile: path.join(dir, 'quarantine.json'),
      release: 'main',
      ...extra,
    },
    {},
  );

describe('aiqa release check', () => {
  it('exits 0 with a go when every measured gate passed', () => {
    const { text, check: c } = check(repoWith(stored('api-1', 'api', ['passed', 'passed'])));
    expect(c.exitCode).toBe(0);
    expect(text).toMatch(/^# Release main: GO\n\nGo for main: all 2 gates passed\./);
    expect(text).toContain('## Not measured');
  });

  it('exits 1 on a planted red gate', () => {
    const { text, check: c } = check(repoWith(stored('ui-1', 'ui', ['passed', 'failed'])));
    expect(c.exitCode).toBe(1);
    expect(text).toContain('# Release main: NO-GO');
    expect(text).toContain('- **Suite ui passes**: It failed: 1 of 2 tests failed');
  });

  it('with --strict, a gate with no result yet blocks it', () => {
    expect(check(repoWith(stored('api-1', 'api', ['passed'])), { strict: true }).check.exitCode).toBe(1);
  });

  it('prints JSON for a pipeline to read', () => {
    const { text } = check(repoWith(stored('api-1', 'api', ['passed'])), { json: true });
    expect(JSON.parse(text)).toMatchObject({ release: 'main', exitCode: 0, note: { decision: 'go' } });
  });

  it('refuses a max age that is not a whole number of days', () => {
    const dir = repoWith();
    expect(() => runReleaseCheck({ root: dir, maxAgeDays: 'soon' })).toThrow(/whole number of days/);
  });

  it('names the release after the flag, then the CI branch', () => {
    expect(releaseName('v1.4.0', { GITHUB_REF_NAME: 'main' })).toBe('v1.4.0');
    expect(releaseName(undefined, { GITHUB_REF_NAME: 'main' })).toBe('main');
    expect(releaseName(undefined, { BRANCH_NAME: 'release/2' })).toBe('release/2');
    expect(releaseName(undefined, {})).toBe('this build');
  });
});
