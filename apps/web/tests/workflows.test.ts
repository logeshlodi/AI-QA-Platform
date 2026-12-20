import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  listWorkflowRuns,
  loadWorkflowRun,
  readArtifacts,
  readStepLog,
  stepRows,
  stepTitle,
  workflowProgress,
} from '../src/lib/workflows';

// The read-only loader behind /workflows (Phase 11, Sprint A3): which runs show, how the plan lines
// up with what happened, and which files a run folder may put on the page.

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-workflows-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const STEPS = ['requirement', 'plan', 'generate', 'execute'];

function state(id: string, status: 'running' | 'done' | 'failed' | 'denied', ran: [string, string][]) {
  return {
    version: 1,
    id,
    goal: `Goal of ${id}`,
    status,
    plan: {
      goal: `Goal of ${id}`,
      steps: STEPS.map((kind) => ({
        id: kind,
        kind,
        input: {},
        why: `why ${kind}`,
        risky: kind === 'generate',
      })),
    },
    results: ran.map(([stepId, s], i) => ({
      stepId,
      kind: stepId,
      status: s,
      startedAt: `2026-12-14T10:0${i}:00.000Z`,
      durationMs: 100 * (i + 1),
      ...(s === 'failed' ? { error: 'the runner timed out' } : {}),
    })),
    replans: 0,
    startedAt: `2026-12-14T10:00:00.000Z`,
    updatedAt: `2026-12-14T10:05:00.000Z`,
  };
}

function write(id: string, body: unknown, log = '', files: Record<string, string> = {}) {
  fs.mkdirSync(path.join(dir, id, 'bugs'), { recursive: true });
  fs.writeFileSync(path.join(dir, id, 'state.json'), JSON.stringify(body));
  fs.writeFileSync(path.join(dir, id, 'steps.jsonl'), log);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, id, name), text);
}

describe('listWorkflowRuns', () => {
  it('lists runs with a readable checkpoint, newest first, and skips the rest', () => {
    write('older', { ...state('older', 'done', [['requirement', 'ok']]), startedAt: '2026-12-13T09:00:00Z' });
    write(
      'newer',
      state('newer', 'running', [
        ['requirement', 'ok'],
        ['plan', 'ok'],
      ]),
    );
    write('hand-edited', { ...state('hand-edited', 'done', []), version: 2 });
    fs.mkdirSync(path.join(dir, 'no-state'));
    fs.writeFileSync(path.join(dir, 'stray.json'), '{}');

    const runs = listWorkflowRuns(dir);
    expect(runs.map((r) => r.id)).toEqual(['newer', 'older']);
    expect(runs[0]).toMatchObject({ status: 'running', stepsDone: 2, stepsPlanned: 4 });
  });

  it('is empty when the runs folder does not exist, and creates nothing', () => {
    const missing = path.join(dir, 'missing');
    expect(listWorkflowRuns(missing)).toEqual([]);
    expect(fs.existsSync(missing)).toBe(false);
  });
});

describe('stepRows', () => {
  it("takes the log's summary for a step, the engine's error for a failure, and marks the rest unreached", () => {
    const s = state('r', 'failed', [
      ['requirement', 'ok'],
      ['plan', 'failed'],
    ]);
    const parsed = loadWorkflowRun(dir, 'r');
    expect(parsed).toBeUndefined(); // nothing written yet
    write(
      'r',
      s,
      JSON.stringify({
        at: 'x',
        runId: 'r',
        step: 'requirement',
        status: 'ok',
        durationMs: 100,
        summary: '2 conditions.',
      }) + '\n',
    );
    const rows = loadWorkflowRun(dir, 'r')!.steps;
    expect(rows.map((r) => r.standing)).toEqual(['ok', 'failed', 'not-reached', 'not-reached']);
    expect(rows[0]?.summary).toBe('2 conditions.');
    expect(rows[1]?.summary).toBe('the runner timed out');
    expect(rows[2]).toMatchObject({ kind: 'generate', risky: true, why: 'why generate' });
  });

  it('marks only the first unfinished step of a running run as next', () => {
    write('r', state('r', 'running', [['requirement', 'ok']]));
    const rows = loadWorkflowRun(dir, 'r')!.steps;
    expect(rows.map((r) => r.standing)).toEqual(['ok', 'waiting', 'not-reached', 'not-reached']);
  });

  it('shows a declined step as declined', () => {
    write(
      'r',
      state('r', 'denied', [
        ['requirement', 'ok'],
        ['plan', 'ok'],
        ['generate', 'denied'],
      ]),
    );
    const view = loadWorkflowRun(dir, 'r')!;
    expect(stepRows(view.state, []).map((r) => r.standing)).toEqual(['ok', 'ok', 'denied', 'not-reached']);
  });
});

describe('readStepLog', () => {
  it('skips a torn line and a line of the wrong shape', () => {
    const good = { at: 'x', runId: 'r', step: 'plan', status: 'ok', durationMs: 5, summary: 'ok' };
    write('r', state('r', 'done', []), [JSON.stringify(good), '{"step":"plan"}', '{"at":"2026-'].join('\n'));
    expect(readStepLog(dir, 'r')).toEqual([good]);
  });
});

describe('the run id and the evidence files', () => {
  it('refuses an id that could leave the runs folder', () => {
    expect(loadWorkflowRun(dir, '..')).toBeUndefined();
    expect(loadWorkflowRun(dir, '../x')).toBeUndefined();
    expect(readArtifacts(dir, '../x')).toEqual([]);
    expect(readStepLog(dir, '../x')).toEqual([]);
  });

  it("shows the story's journey first, then bug reports, and leaves out other files", () => {
    write('r', state('r', 'done', []), '', {
      'release-note.md': 'note',
      'requirement.md': 'req',
      'notes.md': 'other',
      'bugs/z-bug.md': 'bug z',
      'bugs/a-bug.md': 'bug a',
      'state-copy.json': '{}',
      'Upper.md': 'no',
    });
    expect(readArtifacts(dir, 'r').map((a) => a.name)).toEqual([
      'requirement.md',
      'release-note.md',
      'notes.md',
      'bugs/a-bug.md',
      'bugs/z-bug.md',
    ]);
  });

  it('cuts a long file and says so', () => {
    write('r', state('r', 'done', []), '', { 'report.md': 'x'.repeat(70 * 1024) });
    const [report] = readArtifacts(dir, 'r');
    expect(report?.truncated).toBe(true);
    expect(report?.text).toHaveLength(64 * 1024);
  });

  it('names the orchestrated steps plainly and leaves other kinds as they are', () => {
    expect(stepTitle('execute')).toBe('Run the tests');
    expect(stepTitle('run-specs')).toBe('run-specs');
  });
});

describe('workflowProgress', () => {
  it("is the status and each step's standing, what the live stream compares", () => {
    write('live', state('live', 'running', [['requirement', 'ok']]));
    expect(workflowProgress(dir, 'live')).toEqual({
      status: 'running',
      steps: [
        { id: 'requirement', standing: 'ok' },
        { id: 'plan', standing: 'waiting' },
        { id: 'generate', standing: 'not-reached' },
        { id: 'execute', standing: 'not-reached' },
      ],
    });
    expect(workflowProgress(dir, 'missing')).toBeUndefined();
    expect(workflowProgress(dir, '../escape')).toBeUndefined();
  });
});
