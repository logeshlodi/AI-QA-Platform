// The release agent (Phase 11, Sprint A2): every gate's result in, a go or no-go note out. The
// decision is the rules' alone; a model may only word it. These tests run offline with a scripted model.
import { describe, expect, it } from 'vitest';
import {
  AGENT_EVALS,
  MemoryRunLog,
  noteProblems,
  noteRelease,
  RELEASE_CASES,
  releaseByRules,
  releaseDecision,
  renderReleaseNote,
  type GatesRelease,
} from '../src';
import { scriptedModel } from './mock';

const model = (turns: Parameters<typeof scriptedModel>[0]) => ({
  label: 'scripted',
  model: scriptedModel(turns).model,
});

const handoff = (id: string): GatesRelease => RELEASE_CASES.find((c) => c.id === id)!.handoff;
const MIXED = handoff('failed-and-open');

const GOOD_ANSWER = {
  decision: 'no-go',
  headline: 'No-go: the load test misses its p95 threshold and RAG recall@5 is not measured yet.',
  reasons: [{ gate: 'Load test p95', why: 'p95 is 840 ms against the 500 ms threshold.' }],
  open: [{ gate: 'RAG recall@5', action: 'Logesh measures it on the laptop with Ollama.' }],
};

describe('releaseDecision', () => {
  it('matches the labels of every eval case', () => {
    for (const c of RELEASE_CASES) expect(releaseDecision(c.handoff.gates), c.id).toBe(c.expected);
  });
});

describe('the rules-only note', () => {
  it('counts what blocks the release and gives each failed and open gate its line', () => {
    expect(releaseByRules(MIXED)).toEqual({
      decision: 'no-go',
      headline: 'No-go for 2026.12.17: 1 gate failed and 1 gate still open.',
      reasons: [{ gate: 'Load test p95', why: 'It failed: p95 is 840 ms against a 500 ms threshold.' }],
      open: [{ gate: 'RAG recall@5', action: 'Logesh closes it: Measured on the laptop with Ollama.' }],
    });
  });

  it('says go, with the number of gates, when every gate passed', () => {
    expect(releaseByRules(handoff('eight-green')).headline).toBe('Go for 2026.12.18: all 8 gates passed.');
  });

  it('says when an open gate has no owner yet', () => {
    const noOwner: GatesRelease = {
      release: 'r1',
      gates: [{ name: 'Pen test', status: 'open', detail: 'Booked for next week' }],
    };
    expect(releaseByRules(noOwner).open[0]!.action).toBe('It has no owner yet: Booked for next week.');
  });
});

describe('noteRelease', () => {
  it('without a model, writes the note by rules and says why', async () => {
    const note = await noteRelease(MIXED);
    expect(note).toMatchObject({ decision: 'no-go', source: 'rules', reason: 'no model configured' });
  });

  it('uses a model note that keeps the decision and names every gate that is not green', async () => {
    const log = new MemoryRunLog();
    const note = await noteRelease(MIXED, { model: model([{ answer: GOOD_ANSWER }]), log });
    expect(note.source).toBe('model');
    expect(note.headline).toBe(GOOD_ANSWER.headline);
    expect(note.gates).toEqual(MIXED.gates);
    expect(log.records.at(-1)).toMatchObject({ agent: 'release', source: 'model', prompt: 'release@1' });
  });

  it('refuses a model note that ships past a failed gate, leaves a gate out or invents one', async () => {
    const shipIt = { ...GOOD_ANSWER, decision: 'go', headline: 'Go: the load test is close enough.' };
    expect(noteProblems(MIXED, shipIt as never)).toEqual(['decision go, but the gates say no-go']);
    expect(noteProblems(MIXED, { ...GOOD_ANSWER, open: [] } as never)).toEqual([
      'open gate "RAG recall@5" has no action',
    ]);
    expect(
      noteProblems(MIXED, {
        ...GOOD_ANSWER,
        reasons: [...GOOD_ANSWER.reasons, { gate: 'Pen test', why: 'It found 12 issues in the login form.' }],
      } as never),
    ).toEqual(['"Pen test" is not a gate', 'numbers not in the gates: 12']);
    const note = await noteRelease(MIXED, { model: model([{ answer: shipIt }]) });
    expect(note).toMatchObject({ decision: 'no-go', source: 'rules' });
    expect(note.reason).toMatch(/^model note rejected \(decision go/);
  });

  it('refuses gates that break the hand-off contract', async () => {
    await expect(
      noteRelease({ release: 'r', gates: [{ name: 'API', status: 'fail' }] } as GatesRelease),
    ).rejects.toThrow('The gates-release hand-off was refused');
  });
});

describe('the Markdown note', () => {
  it('opens with the decision, lists what blocks it and every gate, and leaves shipping to a person', async () => {
    const withPipe: GatesRelease = {
      release: '2026.12.20',
      gates: [
        { name: 'API | contracts', status: 'fail', detail: 'Two consumers break', owner: 'Orders team' },
      ],
    };
    const md = renderReleaseNote(await noteRelease(withPipe));
    expect(md.split('\n')[0]).toBe('# Release 2026.12.20: NO-GO');
    expect(md).toContain('## Why it cannot go\n\n- **API | contracts**: It failed: Two consumers break.');
    expect(md).toContain('| API \\| contracts | fail | Two consumers break | Orders team |');
    expect(md).not.toContain('## Still open');
    expect(md).toContain("Shipping is a person's decision.");
  });

  it('escapes a backslash in a gate cell, so it cannot undo the escape in front of a pipe', async () => {
    const md = renderReleaseNote(
      await noteRelease({
        release: '2026.12.20',
        gates: [{ name: 'Paths', status: 'fail', detail: 'C:\\temp\\| broke' }],
      }),
    );
    expect(md).toContain('| Paths | fail | C:\\\\temp\\\\\\| broke |');
  });

  it('has no blocking sections when the release can go', async () => {
    const md = renderReleaseNote(await noteRelease(handoff('all-green')));
    expect(md.split('\n')[0]).toBe('# Release 2026.12.14: GO');
    expect(md).not.toContain('## Why it cannot go');
  });
});

describe('the release eval', () => {
  it('passes its gate on the rules alone', async () => {
    const e = AGENT_EVALS.find((x) => x.agent === 'release')!;
    const report = await e.run({ model: { label: 'off' } as never });
    expect(report.total).toBe(6);
    expect(report.accuracy).toBe(1);
  });

  it('with a model that answers by the gates, measures the model', async () => {
    const e = AGENT_EVALS.find((x) => x.agent === 'release')!;
    const answers = RELEASE_CASES.map((c) => ({ answer: releaseByRules(c.handoff) }));
    const report = await e.run({ model: model(answers) });
    expect(report.bySource.model?.correct).toBe(6);
  });
});
