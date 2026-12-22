// Unit tests for token usage, the cost of a run on each model, and how costs are printed.
import { describe, expect, it } from 'vitest';
import { costOnEachModel, formatCost, PRICE_LIST, tokenUsage, type UsageRecord } from '../src';

const call = (
  agent: string,
  startedAt: string,
  input: number,
  output: number,
  costUsd?: number,
): UsageRecord => ({
  agent,
  startedAt,
  model: 'ollama:qwen2.5-coder:7b',
  tokens: { input, output },
  ...(costUsd === undefined ? {} : { costUsd }),
});

const NIGHT = [
  call('triage', '2026-12-19T21:40:00.000Z', 3000, 400),
  call('triage', '2026-12-19T21:41:00.000Z', 2000, 100),
  call('planner', '2026-12-19T21:50:00.000Z', 6000, 1500),
  { agent: 'bug', startedAt: '2026-12-19T21:55:00.000Z', model: 'off' }, // rules only: no tokens
  call('triage', '2026-12-20T21:40:00.000Z', 1000, 50, 0.0012),
];

describe('tokenUsage', () => {
  it('sums tokens per UTC day and per agent, most tokens first, skipping calls without tokens', () => {
    const [first, second] = tokenUsage(NIGHT);
    expect(first).toEqual({
      day: '2026-12-19',
      input: 11000,
      output: 2000,
      calls: 3,
      costUsd: 0,
      byAgent: [
        { agent: 'planner', calls: 1, input: 6000, output: 1500 },
        { agent: 'triage', calls: 2, input: 5000, output: 500 },
      ],
    });
    expect(second).toMatchObject({ day: '2026-12-20', calls: 1, costUsd: 0.0012 });
  });

  it('keeps only the last nights asked for', () => {
    expect(tokenUsage(NIGHT, 1).map((d) => d.day)).toEqual(['2026-12-20']);
    expect(tokenUsage([])).toEqual([]);
  });
});

describe('costOnEachModel', () => {
  it('prices the tokens on every model of the list, cheapest first', () => {
    const costs = costOnEachModel({ input: 1_000_000, output: 100_000 });
    expect(costs).toHaveLength(Object.keys(PRICE_LIST).length);
    expect(costs.find((c) => c.model === 'anthropic:claude-opus-5-5')).toEqual({
      model: 'anthropic:claude-opus-5-5',
      provider: 'anthropic',
      usd: 6,
    });
    expect(costs.map((c) => c.usd)).toEqual([...costs.map((c) => c.usd)].sort((a, b) => a - b));
  });

  it('takes another price list', () => {
    expect(costOnEachModel({ input: 2_000_000, output: 0 }, { 'x:y': { input: 1.25, output: 9 } })).toEqual([
      { model: 'x:y', provider: 'x', usd: 2.5 },
    ]);
  });
});

describe('formatCost', () => {
  it("prints the day's tokens by agent and the price on each model, with the list's date", () => {
    const text = formatCost(tokenUsage(NIGHT)[0], '2026-12-20');
    expect(text).toMatch(
      /^2026-12-19: 3 model calls, 11,000 tokens in and 2,000 out; as run they cost \$0\.00\./,
    );
    expect(text).toContain('| planner | 1 | 6,000 | 1,500 |');
    expect(text).toContain('prices as of 2026-12-20');
    expect(text).toContain('| anthropic:claude-opus-5-5 | $0.084 |');
    expect(formatCost(undefined)).toMatch(/^No model calls with tokens/);
  });
});
