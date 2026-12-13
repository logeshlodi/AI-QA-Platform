// The workflow command's parts: step handlers, plan checking, saved-run listing, and the A1 gate:
// a three-step run stopped after step two resumes from its checkpoint with the same result.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileCheckpointStore, MemoryRunLog, resumeWorkflow, runWorkflow } from '@aiqa/ai-agents';
import type { ResultRecord, StoredRun } from '@aiqa/reporting-engine';
import { formatSavedRuns, formatWorkflowState, listSavedRuns, readPlanFile, workflowHandlers } from '../src';

const result = (
  runId: string,
  testId: string,
  status: ResultRecord['status'],
  errorMessage?: string,
  retry = 0,
) =>
  ({
    runId,
    testId,
    retry,
    title: `test ${testId}`,
    file: 'journeys/a.spec.ts',
    project: 'chromium',
    status,
    durationMs: 100,
    errorMessage,
  }) satisfies ResultRecord;
const run = (id: string, day: number, results: ResultRecord[]): StoredRun => ({
  run: {
    id,
    suite: 'ui',
    startedAt: `2026-11-0${day}T10:00:00Z`,
    finishedAt: `2026-11-0${day}T10:05:00Z`,
    environment: 'local',
  },
  results,
});
const RUNS: StoredRun[] = [
  run('r1', 1, [result('r1', 'b', 'passed')]),
  run('r2', 2, [result('r2', 'b', 'failed', 'boom')]),
  run('r3', 3, [result('r3', 'b', 'passed')]),
  run('r4', 4, [
    result('r4', 'a', 'failed', 'page.goto: net::ERR_CONNECTION_REFUSED at https://www.saucedemo.com/'),
    result('r4', 'b', 'failed', 'Timed out'),
    result('r4', 'b', 'passed', undefined, 1),
  ]),
];
const PLAN_FILE = path.join(__dirname, '..', 'workflows', 'release-check.json');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const tempDir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-wf-'));
  dirs.push(d);
  return d;
};

const handlers = () => workflowHandlers({ runs: () => RUNS, log: new MemoryRunLog() });

describe('aiqa agents workflow', () => {
  it('the sample plan is valid and uses only known step kinds', () => {
    const plan = readPlanFile(PLAN_FILE, Object.keys(handlers()));
    expect(plan.steps.map((s) => s.kind)).toEqual(['parse-story', 'triage', 'diagnose-flaky']);
  });

  it('refuses a plan with an unknown step kind before anything runs', () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, 'plan.json'),
      JSON.stringify({ goal: 'g', steps: [{ id: 'x', kind: 'deploy', input: {} }] }),
    );
    expect(() => readPlanFile('plan.json', Object.keys(handlers()), dir)).toThrow(
      /x \(deploy\).*Known kinds: parse-story/,
    );
  });

  it('refuses a plan that is not valid, naming the field', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ goal: 'g', steps: [] }));
    expect(() => readPlanFile('plan.json', ['triage'], dir)).toThrow(/is not valid:\n- steps:/);
  });

  it('refuses a plan path that leads outside the repository', () => {
    expect(() => readPlanFile('../../etc/passwd', ['triage'], tempDir())).toThrow(/is outside/);
  });

  it('a stopped run resumes from its checkpoint with the same result as a run that never stopped', async () => {
    const plan = readPlanFile(PLAN_FILE, Object.keys(handlers()));
    const whole = await runWorkflow(plan, { handlers: handlers(), id: 'whole' });

    const store = new FileCheckpointStore(tempDir());
    let finished = 0;
    await expect(
      runWorkflow(plan, {
        handlers: handlers(),
        store,
        id: 'stopped',
        onStep: () => {
          finished += 1;
          if (finished === 2) throw new Error('killed');
        },
      }),
    ).rejects.toThrow('killed');
    expect(store.load('stopped')?.results.map((r) => r.stepId)).toEqual(['story', 'triage']);

    const ran: string[] = [];
    const resumed = await resumeWorkflow('stopped', {
      handlers: handlers(),
      store,
      onStep: (r) => void ran.push(r.stepId),
    });
    expect(ran).toEqual(['flaky']);
    expect(resumed.status).toBe('done');
    expect(resumed.results.map((r) => r.output)).toEqual(whole.results.map((r) => r.output));

    const triage = resumed.results[1]?.output as { verdicts: { testId: string; label: string }[] };
    expect(triage.verdicts.map((v) => [v.testId, v.label])).toEqual([
      ['a', 'environment'],
      ['b', 'flaky'],
    ]);
  });

  it('says how to carry on a run that has not finished, and lists saved runs', async () => {
    const dir = tempDir();
    const store = new FileCheckpointStore(dir);
    const plan = readPlanFile(PLAN_FILE, Object.keys(handlers()));
    await runWorkflow(plan, {
      handlers: handlers(),
      store,
      id: 'half',
      onStep: () => {
        throw new Error('killed');
      },
    }).catch(() => undefined);
    const state = store.load('half')!;
    expect(formatWorkflowState(state)).toMatch(
      /ok {6}story \(parse-story\)[\s\S]*not run triage[\s\S]*--resume half$/,
    );
    fs.mkdirSync(path.join(dir, 'broken'));
    fs.writeFileSync(path.join(dir, 'broken', 'state.json'), '{"version":');
    const text = formatSavedRuns(listSavedRuns(dir));
    expect(text).toMatch(/^half {2}running 1\/3 steps/m);
    expect(text).toMatch(/^broken {2}damaged: The checkpoint for run broken is damaged:/m);
  });

  it('a step with bad input fails with what is wrong', async () => {
    const state = await runWorkflow(
      { goal: 'g', steps: [{ id: 's', kind: 'parse-story', input: { text: 'x' }, risky: false }] },
      { handlers: handlers() },
    );
    expect(state.status).toBe('failed');
    expect(state.results[0]?.error).toMatch(/story/);
  });
});
