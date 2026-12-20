import type { StoredRun } from '@aiqa/reporting-engine';
import { describe, expect, it } from 'vitest';
import {
  AGENT_EVALS,
  EVAL_PROMPTS,
  evalPromptVersion,
  formatPromptRegression,
  PROMPT_VERSIONS,
  promptRegression,
  promptScores,
} from '../src';

/** One night of the agents suite: each agent's gate result with its score and prompt version. */
function night(
  day: number,
  scores: Record<string, [version: number, pct: number]>,
  suite = 'agents',
): StoredRun {
  const id = `night-${day}`;
  const startedAt = `2026-12-${String(day).padStart(2, '0')}T03:00:00.000Z`;
  return {
    run: { id, suite, startedAt, finishedAt: startedAt, environment: 'laptop' },
    results: Object.entries(scores).flatMap(([agent, [version, pct]]) => [
      {
        runId: id,
        testId: `${agent}:gate`,
        retry: 0,
        title: `${agent} › gate`,
        file: `agents/${agent}`,
        project: 'ollama:qwen2.5-coder:7b',
        status: 'passed' as const,
        durationMs: 0,
        metrics: { accuracy_pct: pct, prompt_version: version },
      },
      // The run with the retrieve tool measures the index too: never compared.
      {
        runId: id,
        testId: `${agent}:gate [rag]`,
        retry: 0,
        title: `${agent} › gate [rag]`,
        file: `agents/${agent}`,
        project: 'ollama:qwen2.5-coder:7b + retrieval',
        status: 'passed' as const,
        durationMs: 0,
        metrics: { accuracy_pct: 10, prompt_version: version },
      },
    ]),
  };
}

const history = [
  night(14, { triage: [1, 86.7], flaky: [1, 75] }),
  night(15, { triage: [1, 90], flaky: [1, 87.5] }),
  night(16, { triage: [2, 90], flaky: [1, 87.5] }),
];

describe('prompt regression', () => {
  it('fails on a planted drop: a new prompt version scoring 20 points below the one before', () => {
    const planted = [...history, night(17, { triage: [3, 70], flaky: [1, 87.5] })];
    const rows = promptRegression(promptScores(planted));
    expect(rows.find((r) => r.agent === 'triage')).toEqual({
      agent: 'triage',
      version: 3,
      pct: 70,
      previous: { version: 2, pct: 90 },
      drop: 20,
      verdict: 'regressed',
    });
    expect(formatPromptRegression(rows)).toMatch(
      /^Prompt regression: 1 prompt\(s\) dropped more than 5 points against the version before \(triage\)\./,
    );
  });

  it('passes without it: same score, or within the allowed points', () => {
    const rows = promptRegression(promptScores([...history, night(17, { triage: [3, 86.7] })]));
    expect(rows.find((r) => r.agent === 'triage')).toMatchObject({ drop: 3.3, verdict: 'held' });
    expect(promptRegression(promptScores(history)).find((r) => r.agent === 'triage')).toMatchObject({
      previous: { version: 1, pct: 90 },
      drop: 0,
      verdict: 'held',
    });
    expect(formatPromptRegression(promptRegression(promptScores(history)))).toMatch(
      /^Prompt regression: no prompt dropped/,
    );
  });

  it('compares against the last score of the version before, not its best or its first', () => {
    const runs = [night(1, { bug: [1, 95] }), night(2, { bug: [1, 80] }), night(3, { bug: [2, 82] })];
    expect(promptRegression(promptScores(runs))[0]).toMatchObject({
      previous: { pct: 80 },
      verdict: 'improved',
    });
  });

  it('has nothing to compare for a first version, and reads only the suite it is given', () => {
    const rows = promptRegression(
      promptScores([night(1, { release: [1, 100] }), night(2, { bug: [2, 0] }, 'other')]),
    );
    expect(rows).toEqual([{ agent: 'release', version: 1, pct: 100, verdict: 'first version' }]);
    expect(formatPromptRegression([])).toMatch(/no recorded scores carry a prompt version yet/);
  });

  it('the allowed drop is a setting', () => {
    const runs = [...history, night(17, { triage: [3, 86.7] })];
    expect(promptRegression(promptScores(runs), 2).find((r) => r.agent === 'triage')!.verdict).toBe(
      'regressed',
    );
  });

  it('knows the prompt of every eval, so each recorded score carries its version', () => {
    for (const [agent, id] of Object.entries(EVAL_PROMPTS))
      expect(evalPromptVersion(agent)).toBe(PROMPT_VERSIONS[id]);
    expect(evalPromptVersion('kit')).toBeUndefined();
    for (const e of AGENT_EVALS) expect(EVAL_PROMPTS[e.agent], e.agent).toBeDefined();
  });
});
