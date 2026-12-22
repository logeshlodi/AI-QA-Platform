// Unit tests for the agent usage view: tokens per night and the price on each model.
import { describe, expect, it } from 'vitest';
import { agentUsageView } from '../src/lib/agent-usage';

describe('agentUsageView', () => {
  it('charts tokens per night and prices the latest night on each model', () => {
    const view = agentUsageView([
      {
        agent: 'triage',
        startedAt: '2026-12-18T21:40:00Z',
        model: 'ollama:m',
        tokens: { input: 900, output: 100 },
      },
      {
        agent: 'triage',
        startedAt: '2026-12-19T21:40:00Z',
        model: 'ollama:m',
        tokens: { input: 1500, output: 500 },
      },
    ]);
    expect(view.tokens).toEqual([
      { label: '18 Dec', value: 1000 },
      { label: '19 Dec', value: 2000 },
    ]);
    expect(view.latest).toMatchObject({ day: '2026-12-19', calls: 1 });
    expect(view.costs.length).toBeGreaterThan(0);
    expect(view.pricesAsOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('has no latest night before any call recorded tokens, so the page shows no section', () => {
    expect(agentUsageView([])).toMatchObject({ tokens: [], latest: undefined, costs: [] });
  });
});
