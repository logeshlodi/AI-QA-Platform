// Unit tests for comparing models on the evals and reading the model settings from the environment.
import { describe, expect, it } from 'vitest';
import { compareModels, formatModelComparison, modelEnv, type AgentEval, type EvalReport } from '../src';

const report = (correct: number, total: number): EvalReport<string> => ({
  total,
  correct,
  accuracy: correct / total,
  confusion: {},
  bySource: {},
  outcomes: [],
});

/** An eval that scores by which model it is given, so the two sides differ. */
const fakeEval = (agent: string, gate: number, scores: Record<string, number>): AgentEval => ({
  agent,
  gate,
  measures: 'test',
  modelCalls: 1,
  run: async (ctx) => {
    if (ctx.model.label === 'down') throw new Error('connect ECONNREFUSED 127.0.0.1:11434');
    return report(scores[ctx.model.label] ?? 0, 10);
  },
});

describe('modelEnv', () => {
  it('reads provider:model, splitting at the first colon only', () => {
    expect(modelEnv('ollama:qwen3:8b', { OLLAMA_URL: 'http://x' })).toEqual({
      OLLAMA_URL: 'http://x',
      AI_ENABLED: true,
      AGENT_PROVIDER: 'ollama',
      AGENT_MODEL: 'qwen3:8b',
      OLLAMA_MODEL: 'qwen3:8b',
    });
    expect(modelEnv('openai:gpt-6-luna', {})).toMatchObject({
      AGENT_PROVIDER: 'openai',
      AGENT_MODEL: 'gpt-6-luna',
    });
  });

  it('refuses a provider it does not know, or no model', () => {
    expect(() => modelEnv('qwen3', {})).toThrow(/provider:model/);
    expect(() => modelEnv('mystery:model', {})).toThrow(/Not "mystery:model"/);
    expect(() => modelEnv('ollama:', {})).toThrow(/provider:model/);
  });
});

describe('compareModels', () => {
  const evals = [fakeEval('triage', 0.8, { a: 9, b: 7 }), fakeEval('flaky', 0.75, { a: 6, b: 8 })];

  it('runs every eval on both models and reports each against its gate', async () => {
    const seen: string[] = [];
    const rows = await compareModels(evals, { label: 'a' }, { label: 'b' }, {}, (l) => seen.push(l));
    expect(rows.map((r) => [r.agent, r.a.correct, r.b.correct])).toEqual([
      ['triage', 9, 7],
      ['flaky', 6, 8],
    ]);
    expect(seen).toEqual(['triage: a…', 'triage: b…', 'flaky: a…', 'flaky: b…']);
    const text = formatModelComparison(rows, 'a', 'b');
    expect(text).toMatch(
      /^# Agent evals: a against b\n\na reaches 1 of 2 gates in [\d.]+ minutes; b reaches 1 in/,
    );
    expect(text).toContain('| triage | 80% | 9/10 = 90%, 0.0 min | 7/10 = 70% (below gate), 0.0 min | a |');
    expect(text).toContain('| flaky | 75% | 6/10 = 60% (below gate), 0.0 min | 8/10 = 80%, 0.0 min | b |');
  });

  it('carries on when one model is down, and says so in its cell', async () => {
    const rows = await compareModels([evals[0]!], { label: 'a' }, { label: 'down' });
    expect(rows[0]!.b.error).toMatch(/ECONNREFUSED/);
    expect(formatModelComparison(rows, 'a', 'down')).toContain('did not run (connect ECONNREFUSED');
  });
});
