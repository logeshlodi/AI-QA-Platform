// The release check (Phase 12, I3): every gate's latest result from disk, the release agent's note by
// its rules alone, and the exit code `aiqa release check` returns. The gate: a planted red gate makes
// it exit 1; a green set makes it exit 0.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRunRepository, type ResultRecord, type StoredRun } from '@aiqa/reporting-engine';
import type { QuarantinedTest } from '@aiqa/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  mutationScore,
  readReleaseSources,
  releaseCheck,
  releaseGates,
  renderReleaseCheck,
  type K6SummaryExport,
  type MutationReport,
  type ReleaseSources,
} from '../src';

const NOW = new Date('2026-12-18T12:00:00.000Z');

const stored = (id: string, suite: string, day: string, statuses: ResultRecord['status'][]): StoredRun => ({
  run: {
    id,
    suite,
    startedAt: `2026-12-${day}T09:00:00.000Z`,
    finishedAt: `2026-12-${day}T09:05:00.000Z`,
    environment: 'ci',
  },
  results: statuses.map((status, i) => ({
    runId: id,
    testId: `${suite}-${i}`,
    retry: 0,
    title: `${suite} test ${i}`,
    file: `${suite}.spec.ts`,
    project: 'chromium',
    status,
    durationMs: 100,
  })),
});

const k6 = (crossed: boolean): K6SummaryExport => ({
  metrics: {
    http_req_duration: { thresholds: { 'p(95)<500': crossed } },
    http_req_failed: { thresholds: { 'rate<0.01': { ok: true } } },
  },
});

const mutants = (killed: number, survived: number): MutationReport => ({
  files: {
    'a.ts': {
      mutants: [
        ...Array.from({ length: killed }, () => ({ status: 'Killed' })),
        ...Array.from({ length: survived }, () => ({ status: 'Survived' })),
        { status: 'Ignored' },
      ],
    },
  },
});

const GREEN: ReleaseSources = {
  runs: [
    stored('api-1', 'api', '17', ['passed', 'passed']),
    stored('api-2', 'api', '18', ['passed', 'passed', 'passed']),
    stored('ui-1', 'ui', '18', ['passed', 'passed']),
    stored('aq-1', 'agents-quality', '18', ['passed']),
  ],
  quarantine: [],
  k6: k6(false),
  ux: {
    generatedAt: '2026-12-18T09:00:00.000Z',
    score: 96,
    surfaces: [{ surface: 'web', score: 96, areas: [], newFindings: [] }],
  },
  mutation: mutants(9, 1),
};

describe('release gates', () => {
  it('passes every gate on a green set, and the check exits 0 with a go', () => {
    const check = releaseCheck(GREEN, { release: 'main', now: NOW });
    expect(check.gates.map((g) => [g.id, g.status])).toEqual([
      ['suite:api', 'pass'],
      ['suite:ui', 'pass'],
      ['quarantine', 'pass'],
      ['load-slos', 'pass'],
      ['ux', 'pass'],
      ['mutation', 'pass'],
      ['agent-quality', 'pass'],
    ]);
    expect(check.note?.decision).toBe('go');
    expect(check.note?.headline).toBe('Go for main: all 7 gates passed.');
    expect(check.note?.source).toBe('rules');
    expect(check.exitCode).toBe(0);
  });

  it('reads only the newest run of each suite', () => {
    const api = releaseGates(GREEN, { now: NOW }).find((g) => g.id === 'suite:api')!;
    expect(api.detail).toBe('3 tests in the run of 2026-12-18 09:00 UTC');
    expect(api.evidence).toEqual({ label: 'run api-2', runId: 'api-2', page: '/runs/api-2' });
  });

  it('exits 1 on a planted red gate: one failed test in the newest ui run', () => {
    const red = { ...GREEN, runs: [...GREEN.runs, stored('ui-2', 'ui', '18', ['passed', 'failed'])] };
    red.runs[red.runs.length - 1]!.run.startedAt = '2026-12-18T10:00:00.000Z';
    const check = releaseCheck(red, { release: 'main', now: NOW });
    expect(check.exitCode).toBe(1);
    expect(check.note?.decision).toBe('no-go');
    expect(check.note?.reasons).toEqual([
      { gate: 'Suite ui passes', why: 'It failed: 1 of 2 tests failed in the run of 2026-12-18 10:00 UTC.' },
    ]);
  });

  it('fails the load gate on a crossed threshold, the UX gate on a new finding, and mutation below 80%', () => {
    const gates = releaseGates(
      {
        ...GREEN,
        k6: k6(true),
        ux: {
          ...GREEN.ux!,
          surfaces: [{ surface: 'web', score: 80, areas: [], newFindings: ['keyboard: trap'] }],
        },
        mutation: mutants(7, 3),
      },
      { now: NOW },
    );
    const by = (id: string) => gates.find((g) => g.id === id)!;
    expect(by('load-slos')).toMatchObject({
      status: 'fail',
      detail: '1 threshold crossed: http_req_duration p(95)<500',
    });
    expect(by('ux')).toMatchObject({
      status: 'fail',
      detail: '1 new finding (score 96%): web: keyboard: trap',
    });
    expect(by('mutation')).toMatchObject({ status: 'fail', detail: '70% of 10 mutants caught' });
  });

  it('leaves the quarantine open while a test is in it, and says which can come back', () => {
    const test: QuarantinedTest = {
      title: 'ui test 0',
      suite: 'ui',
      reason: 'flaky',
      addedBy: 'flaky-hunter',
      since: '2026-12-01T00:00:00.000Z',
      releaseAfter: 1,
    };
    const quarantineRun = stored('ui-q', 'ui-quarantine', '17', ['passed']);
    quarantineRun.results[0]!.title = 'ui test 0';
    const runs = [...GREEN.runs, quarantineRun];
    const gates = releaseGates({ ...GREEN, runs, quarantine: [test] }, { now: NOW });
    expect(gates.find((g) => g.id === 'quarantine')).toMatchObject({
      status: 'open',
      detail:
        '1 test in quarantine, left out of the suites (1 passed enough quarantine runs to come back): ui test 0',
      owner: 'QA',
    });
    // The quarantine job's own runs are not a suite gate.
    expect(gates.some((g) => g.id === 'suite:ui-quarantine')).toBe(false);
  });

  it('leaves an old run open: a week-old green run says nothing about this build', () => {
    const old = { ...GREEN, runs: [stored('api-old', 'api', '01', ['passed'])] };
    expect(releaseGates(old, { now: NOW }).find((g) => g.id === 'suite:api')).toMatchObject({
      status: 'open',
      detail: 'the latest run is 17 days old (2026-12-01 09:00 UTC): run it again',
    });
  });

  it('lists what was not measured and leaves it out of the decision, unless strict', () => {
    const partial: ReleaseSources = { runs: GREEN.runs, quarantine: [] };
    const check = releaseCheck(partial, { now: NOW });
    expect(check.gates.filter((g) => g.status === 'not measured').map((g) => g.id)).toEqual([
      'load-slos',
      'ux',
      'mutation',
    ]);
    expect(check.exitCode).toBe(0);
    expect(renderReleaseCheck(check)).toContain('## Not measured');

    const strict = releaseCheck(partial, { now: NOW, strict: true });
    expect(strict.exitCode).toBe(1);
    expect(strict.note?.open.map((o) => o.gate)).toEqual([
      'Load test meets its SLOs',
      'UX scorecard has no new findings',
      'Mutation score is at least 80%',
    ]);
  });

  it('never calls it a go when no suite has a run', () => {
    const check = releaseCheck({ runs: [], quarantine: [] }, { now: NOW });
    expect(check.note).toBeUndefined();
    expect(check.exitCode).toBe(1);
    expect(renderReleaseCheck(check)).toMatch(
      /^# Release this build: NO-GO\n\nNo suite has a run in the history yet/,
    );
  });

  it('scores mutants the way Stryker does: ignored ones do not count', () => {
    expect(mutationScore(mutants(9, 1))).toEqual({ score: 90, mutants: 10 });
    expect(mutationScore({ files: {} })).toBeUndefined();
  });
});

describe('reading the sources from disk', () => {
  let dir = '';
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('reads the history, quarantine, k6, UX and mutation files, and a missing one is not an error', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-release-'));
    const history = path.join(dir, '.aiqa', 'history');
    const repo = createRunRepository(history, 'json');
    repo.saveRun(stored('api-9', 'api', '18', ['passed']));
    repo.close();
    fs.mkdirSync(path.join(dir, 'reports', 'mutation'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'reports', 'mutation', 'mutation.json'), JSON.stringify(mutants(4, 1)));

    const sources = readReleaseSources({ root: dir, quarantineFile: path.join(dir, 'quarantine.json') });
    expect(sources.runs.map((r) => r.run.id)).toEqual(['api-9']);
    expect(sources.quarantine).toEqual([]);
    expect(sources.k6).toBeUndefined();
    expect(sources.ux).toBeUndefined();
    expect(sources.files?.mutation).toBe('reports/mutation/mutation.json');

    const check = releaseCheck(sources, { now: NOW, release: 'main' });
    expect(check.gates.find((g) => g.id === 'mutation')).toMatchObject({
      status: 'pass',
      detail: '80% of 5 mutants caught',
    });
    expect(renderReleaseCheck(check)).toContain(
      '- Mutation score is at least 80%: mutation report (reports/mutation/mutation.json)',
    );
  });
});
