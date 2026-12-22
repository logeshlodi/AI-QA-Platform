// Unit tests for agentRetriever: agents get a retriever only when RAG_ENABLED is true.
import { describe, expect, it } from 'vitest';
import type { Retriever } from '@aiqa/ai-agents';
import { parseEnv } from '@aiqa/shared';
import { abVerdict, agentRetriever, formatAb, withoutSources, type AbRow } from '../src/commands/retrieval';

const fake: Retriever = async () => [];
const found = () => ({ retriever: fake });

describe('agentRetriever', () => {
  it('gives nothing unless RAG_ENABLED is true', () => {
    expect(agentRetriever('triage', parseEnv({}), found)).toBeUndefined();
  });

  it('gives the search to the agents RAG_AGENTS names, by default the Planner and Healing review', () => {
    const byDefault = parseEnv({ RAG_ENABLED: 'true' });
    expect(agentRetriever('planner', byDefault, found)).toBe(fake);
    expect(agentRetriever('healing-review', byDefault, found)).toBe(fake);
    expect(agentRetriever('triage', byDefault, found)).toBeUndefined();
    expect(agentRetriever('generator', byDefault, found)).toBeUndefined();
    expect(agentRetriever('generator', parseEnv({ RAG_ENABLED: 'true', RAG_AGENTS: 'all' }), found)).toBe(
      fake,
    );
    const some = parseEnv({ RAG_ENABLED: 'true', RAG_AGENTS: 'triage' });
    expect(agentRetriever('triage', some, found)).toBe(fake);
    expect(agentRetriever('generator', some, found)).toBeUndefined();
  });

  it('gives nothing when there is no index', () => {
    expect(agentRetriever('triage', parseEnv({ RAG_ENABLED: 'true' }), () => ({}))).toBeUndefined();
  });
});

describe('withoutSources', () => {
  const recording = () => {
    const asked: (readonly string[] | undefined)[] = [];
    const retriever: Retriever = async (_query, options) => {
      asked.push(options?.sources);
      return [];
    };
    return { retriever, asked };
  };

  it('drops the sources it is told to and keeps the rest', async () => {
    const { retriever, asked } = recording();
    await withoutSources(retriever, ['run-history', 'decisions'])('q', { sources: ['run-history', 'docs'] });
    expect(asked).toEqual([['docs']]);
  });

  it('asks nothing when every source the agent wants was dropped', async () => {
    const { retriever, asked } = recording();
    expect(await withoutSources(retriever, ['decisions'])('q', { sources: ['decisions'] })).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('passes a search with no source filter through unchanged', async () => {
    const { retriever, asked } = recording();
    await withoutSources(retriever, ['decisions'])('q');
    expect(asked).toEqual([undefined]);
  });
});

describe('abVerdict', () => {
  const row = (agent: string, without: AbRow['without'], withRag: AbRow['with']): AbRow => ({
    agent,
    without,
    with: withRag,
  });

  it('turns the tool off for any agent that scores lower', () => {
    expect(abVerdict(row('planner', { correct: 8, total: 10 }, { correct: 7, total: 10 }))).toBe(
      'off: it scored lower',
    );
  });

  it('keeps it for the planner and healing review when the score holds', () => {
    expect(abVerdict(row('planner', { correct: 8, total: 10 }, { correct: 8, total: 10 }))).toBe('keep');
    expect(abVerdict(row('healing-review', { correct: 5, total: 5 }, { correct: 5, total: 5 }))).toBe('keep');
  });

  it('asks triage and the generator for a gain', () => {
    expect(abVerdict(row('triage', { correct: 20, total: 33 }, { correct: 20, total: 33 }))).toBe(
      'off: no gain',
    );
    expect(abVerdict(row('triage', { correct: 20, total: 33 }, { correct: 22, total: 33 }))).toBe('keep');
  });

  it('counts fewer generator attempts at the same result as a gain', () => {
    expect(
      abVerdict(
        row('generator', { correct: 1, total: 1, attempts: 2 }, { correct: 1, total: 1, attempts: 1 }),
      ),
    ).toBe('keep');
    expect(
      abVerdict(
        row('generator', { correct: 1, total: 1, attempts: 1 }, { correct: 1, total: 1, attempts: 1 }),
      ),
    ).toBe('off: no gain');
  });
});

describe('formatAb', () => {
  it('shows both scores side by side and suggests RAG_AGENTS from the verdicts', () => {
    const out = formatAb([
      { agent: 'triage', without: { correct: 20, total: 33 }, with: { correct: 23, total: 33 } },
      {
        agent: 'generator',
        without: { correct: 1, total: 1, attempts: 1 },
        with: { correct: 1, total: 1, attempts: 1 },
      },
    ]);
    expect(out).toContain('20/33 (61%)');
    expect(out).toContain('23/33 (70%)');
    expect(out).toContain('attempts 1 -> 1');
    expect(out).toContain('off: no gain');
    expect(out).toContain('Suggested: RAG_AGENTS=triage');
  });

  it('suggests none when no agent gains', () => {
    expect(
      formatAb([{ agent: 'triage', without: { correct: 2, total: 3 }, with: { correct: 1, total: 3 } }]),
    ).toContain('Suggested: RAG_AGENTS=none');
  });
});
