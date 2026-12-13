// The workflow engine (Phase 11, Sprint A1): plans of typed steps, checkpoints, resume, re-planning
// and approval per risky step. The first test is the sprint's gate from docs/agentic-plan.md: a
// three-step run stopped after step two resumes from its checkpoint with the same result.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FileCheckpointStore,
  MemoryCheckpointStore,
  type WorkflowPlan,
  resumeWorkflow,
  runWorkflow,
  type StepApprovalRequest,
  type StepHandler,
  type WorkflowState,
} from '../src';

const threeSteps: WorkflowPlan = {
  goal: 'find the failing checkout test and say why it fails',
  steps: [
    { id: 'list', kind: 'list-specs', input: { folder: 'checkout' }, risky: false },
    { id: 'run', kind: 'run-specs', input: { grep: 'checkout' }, risky: false },
    { id: 'triage', kind: 'triage', input: {}, risky: false },
  ],
};

/** Handlers that count their calls, so a test can see which steps ran again. */
function countingHandlers(): { calls: string[]; handlers: Record<string, StepHandler> } {
  const calls: string[] = [];
  const handlers: Record<string, StepHandler> = {
    'list-specs': async () => {
      calls.push('list-specs');
      return ['checkout.spec.ts'];
    },
    'run-specs': async ({ results }) => {
      calls.push('run-specs');
      return { failed: results.get('list')?.output, passed: 0 };
    },
    triage: async ({ results }) => {
      calls.push('triage');
      return { cause: 'product', from: results.get('run')?.output };
    },
  };
  return { calls, handlers };
}

/** A clock that moves one second per reading, so saved times are the same in every run. */
function fixedClock(): () => Date {
  let t = Date.parse('2026-12-13T10:00:00Z');
  return () => new Date((t += 1000));
}

/** What a run produced, without the times, which differ between a run and its resume. */
const outcome = (s: WorkflowState) => ({
  status: s.status,
  results: s.results.map((r) => ({ stepId: r.stepId, status: r.status, output: r.output })),
});

class Killed extends Error {}

describe('runWorkflow and resumeWorkflow', () => {
  it('a three-step run stopped after step two resumes from its checkpoint with the same result', async () => {
    const whole = countingHandlers();
    const straight = await runWorkflow(threeSteps, { id: 'straight', handlers: whole.handlers });

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-runs-'));
    const store = new FileCheckpointStore(dir);
    const first = countingHandlers();
    await expect(
      runWorkflow(threeSteps, {
        id: 'killed',
        handlers: first.handlers,
        store,
        // Stops the process the way a crash would: after step two's checkpoint is on disk.
        onStep: (result) => {
          if (result.stepId === 'run') throw new Killed('stopped after step two');
        },
      }),
    ).rejects.toBeInstanceOf(Killed);
    expect(first.calls).toEqual(['list-specs', 'run-specs']);
    expect(fs.existsSync(path.join(dir, 'killed', 'state.json'))).toBe(true);

    const second = countingHandlers();
    const resumed = await resumeWorkflow('killed', { handlers: second.handlers, store });

    expect(second.calls).toEqual(['triage']);
    expect(outcome(resumed)).toEqual(outcome(straight));
    expect(resumed.status).toBe('done');
    expect(store.load('killed')?.status).toBe('done');
  });

  it('passes each step the results of the steps before it', async () => {
    const { handlers } = countingHandlers();
    const state = await runWorkflow(threeSteps, { handlers });
    expect(state.results.at(-1)?.output).toEqual({
      cause: 'product',
      from: { failed: ['checkout.spec.ts'], passed: 0 },
    });
  });

  it('returns a finished run as it is when asked to resume it', async () => {
    const store = new MemoryCheckpointStore();
    const { handlers, calls } = countingHandlers();
    await runWorkflow(threeSteps, { id: 'done-run', handlers, store });
    calls.length = 0;
    const again = await resumeWorkflow('done-run', { handlers, store });
    expect(again.status).toBe('done');
    expect(calls).toEqual([]);
  });

  it('says plainly when there is no checkpoint for a run', async () => {
    await expect(
      resumeWorkflow('nothing-here', { handlers: {}, store: new MemoryCheckpointStore() }),
    ).rejects.toThrow('There is no checkpoint for run nothing-here.');
  });

  it('refuses a plan with two steps of the same id before running anything', async () => {
    const { handlers, calls } = countingHandlers();
    const twice = { ...threeSteps, steps: [threeSteps.steps[0]!, threeSteps.steps[0]!] };
    await expect(runWorkflow(twice, { handlers })).rejects.toThrow('step ids must be unique');
    expect(calls).toEqual([]);
  });
});

describe('re-planning', () => {
  const flaky: WorkflowPlan = {
    goal: 'run the smoke suite',
    steps: [
      { id: 'build', kind: 'ok', input: {}, risky: false },
      { id: 'smoke', kind: 'boom', input: {}, risky: false },
    ],
  };
  const handlers: Record<string, StepHandler> = {
    ok: async ({ input }) => ({ ran: input }),
    boom: async () => {
      throw new Error('the site did not answer');
    },
  };

  it('keeps the finished steps and runs the new plan after a step fails', async () => {
    const seen: string[] = [];
    const state = await runWorkflow(flaky, {
      handlers,
      replan: async ({ failed }) => {
        seen.push(failed.error ?? '');
        return {
          goal: flaky.goal,
          steps: [
            // The new plan repeats a finished step; it must not run again.
            { id: 'build', kind: 'ok', input: {}, risky: false },
            { id: 'smoke-retry', kind: 'ok', input: { site: 'mirror' }, risky: false },
          ],
        };
      },
    });
    expect(seen).toEqual(['the site did not answer']);
    expect(state.status).toBe('done');
    expect(state.replans).toBe(1);
    expect(state.results.map((r) => `${r.stepId}:${r.status}`)).toEqual([
      'build:ok',
      'smoke:failed',
      'smoke-retry:ok',
    ]);
  });

  it('stops as failed with the reason when there is no re-plan', async () => {
    const state = await runWorkflow(flaky, { handlers });
    expect(state.status).toBe('failed');
    expect(state.reason).toBe('step smoke failed: the site did not answer');
  });

  it('gives up after the allowed number of re-plans', async () => {
    let asked = 0;
    const state = await runWorkflow(flaky, {
      handlers,
      maxReplans: 2,
      replan: async () => {
        asked++;
        return { goal: flaky.goal, steps: [{ id: `again-${asked}`, kind: 'boom', input: {}, risky: false }] };
      },
    });
    expect(asked).toBe(2);
    expect(state.status).toBe('failed');
    expect(state.reason).toBe('step again-2 failed: the site did not answer');
  });

  it('stops when the shared step budget runs out', async () => {
    let asked = 0;
    const state = await runWorkflow(flaky, {
      handlers,
      maxReplans: 10,
      maxSteps: 3,
      replan: async () => ({
        goal: flaky.goal,
        steps: [{ id: `again-${++asked}`, kind: 'boom', input: {}, risky: false }],
      }),
    });
    expect(state.results).toHaveLength(3);
    expect(state.status).toBe('failed');
    expect(state.reason).toBe('the step budget (3) ran out');
  });

  it('fails a step whose kind has no handler, naming the kind', async () => {
    const state = await runWorkflow(
      { goal: 'x', steps: [{ id: 'a', kind: 'unknown', input: {}, risky: false }] },
      { handlers },
    );
    expect(state.reason).toBe('step a failed: no handler for steps of kind "unknown"');
  });
});

describe('approval per risky step', () => {
  const withRiskyStep: WorkflowPlan = {
    goal: 'heal the login locator and open a pull request',
    steps: [
      { id: 'heal', kind: 'heal', input: { spec: 'login.spec.ts' }, risky: false },
      {
        id: 'open-pr',
        kind: 'open-pr',
        input: { branch: 'heal/login' },
        why: 'the healed locator passed three runs',
        risky: true,
      },
    ],
  };

  function handlers(opened: string[]): Record<string, StepHandler> {
    return {
      heal: async () => ({ locator: "getByRole('button', { name: 'Log in' })" }),
      'open-pr': async ({ input }) => {
        opened.push(JSON.stringify(input));
        return { pr: 1 };
      },
    };
  }

  it('does not run a risky step when nobody approves it (the default)', async () => {
    const opened: string[] = [];
    const state = await runWorkflow(withRiskyStep, { handlers: handlers(opened) });
    expect(opened).toEqual([]);
    expect(state.status).toBe('denied');
    expect(state.reason).toBe('a person declined step open-pr');
  });

  it('shows the person the step, the reason and what was found, then runs it on a yes', async () => {
    const opened: string[] = [];
    const asked: StepApprovalRequest[] = [];
    const state = await runWorkflow(withRiskyStep, {
      id: 'heal-run',
      handlers: handlers(opened),
      approve: async (request) => {
        asked.push(request);
        return true;
      },
    });
    expect(state.status).toBe('done');
    expect(opened).toEqual(['{"branch":"heal/login"}']);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      runId: 'heal-run',
      step: { id: 'open-pr', why: 'the healed locator passed three runs' },
      evidence: [{ stepId: 'heal', kind: 'heal' }],
    });
    expect(asked[0]!.evidence[0]!.output).toContain('Log in');
  });

  it('clips long evidence so it can be read on a phone', async () => {
    const asked: StepApprovalRequest[] = [];
    await runWorkflow(
      {
        goal: 'x',
        steps: [
          { id: 'big', kind: 'big', input: {}, risky: false },
          { id: 'act', kind: 'act', input: {}, risky: true },
        ],
      },
      {
        handlers: { big: async () => 'a'.repeat(5000), act: async () => 'done' },
        approve: async (r) => {
          asked.push(r);
          return true;
        },
      },
    );
    expect(asked[0]!.evidence[0]!.output).toHaveLength(500);
  });
});

describe('FileCheckpointStore', () => {
  const tempStore = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-runs-'));
    return { dir, store: new FileCheckpointStore(dir) };
  };

  it('saves the state where --resume looks for it, with no temporary file left', async () => {
    const { dir, store } = tempStore();
    const { handlers } = countingHandlers();
    await runWorkflow(threeSteps, { id: 'saved', handlers, store, now: fixedClock() });
    expect(fs.readdirSync(path.join(dir, 'saved'))).toEqual(['state.json']);
    expect(store.load('saved')).toMatchObject({ id: 'saved', status: 'done', version: 1 });
  });

  it('answers undefined for a run it has never seen', () => {
    expect(tempStore().store.load('never-ran')).toBeUndefined();
  });

  it('refuses a damaged checkpoint, saying which field is wrong', () => {
    const { dir, store } = tempStore();
    fs.mkdirSync(path.join(dir, 'edited'));
    fs.writeFileSync(
      path.join(dir, 'edited', 'state.json'),
      JSON.stringify({ version: 1, id: 'edited', status: 'paused' }),
    );
    expect(() => store.load('edited')).toThrow(/checkpoint for run edited is damaged:[\s\S]*- status:/);
  });

  it('refuses a checkpoint cut short by a crash', () => {
    const { dir, store } = tempStore();
    fs.mkdirSync(path.join(dir, 'cut'));
    fs.writeFileSync(path.join(dir, 'cut', 'state.json'), '{"version": 1, "id": "cu');
    expect(() => store.load('cut')).toThrow(
      'The checkpoint for run cut is damaged:\n- (root): not valid JSON',
    );
  });

  it('refuses a run id that could reach outside the runs folder', () => {
    expect(() => tempStore().store.load('../secrets')).toThrow('"../secrets" is not a run id.');
  });
});
