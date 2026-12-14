// The agents' retrieve tool from the CLI's side (Phase 10 R3): when each agent gets it, and the
// with-and-without comparison that decides whether it should.
import { retrievingAgents, type Retriever, type RetrievingAgent } from '@aiqa/ai-agents';
import { knowledgeRetriever, type PassageSearch } from '@aiqa/rag-engine';
import type { Env } from '@aiqa/shared';

/**
 * The retriever for one agent, or undefined: RAG_ENABLED must be true, the index must exist, and
 * RAG_AGENTS must name the agent (default the Planner and Healing review). Agents then search through their `retrieve` tool.
 */
export function agentRetriever(
  agent: RetrievingAgent,
  env: Env,
  find: (env: Env) => { retriever?: PassageSearch } = knowledgeRetriever,
): Retriever | undefined {
  if (!env.RAG_ENABLED || !retrievingAgents(env.RAG_AGENTS).includes(agent)) return undefined;
  return find(env).retriever;
}

/** The same search with some sources left out, whatever the agent asks for. */
export function withoutSources(retriever: Retriever, drop: readonly string[]): Retriever {
  return (query, options = {}) => {
    const wanted = (options.sources ?? []).filter((s) => !drop.includes(s));
    // An agent whose every source was dropped gets nothing rather than an unfiltered search.
    if (options.sources?.length && !wanted.length) return Promise.resolve([]);
    return retriever(query, { ...options, ...(wanted.length ? { sources: wanted } : {}) });
  };
}

/**
 * Left out of the A/B eval's searches: the run history holds the evals' own recorded results ("expected
 * product, got test") and decisions.jsonl people's labels, so either could hand a case its answer.
 */
export const AB_EXCLUDED_SOURCES = ['run-history', 'decisions'] as const;

export interface AbRow {
  agent: string;
  without: { correct: number; total: number; attempts?: number };
  with: { correct: number; total: number; attempts?: number };
}

export type AbVerdict = 'keep' | 'off: it scored lower' | 'off: no gain';

/** The R3 gate: no agent may score lower; triage and the generator must also gain on a measure. */
export function abVerdict(row: AbRow): AbVerdict {
  const share = (r: AbRow['with']) => (r.total ? r.correct / r.total : 0);
  const before = share(row.without);
  const after = share(row.with);
  if (after < before) return 'off: it scored lower';
  if (row.agent !== 'triage' && row.agent !== 'generator') return 'keep';
  if (after > before) return 'keep';
  const fewerAttempts =
    row.with.attempts !== undefined &&
    row.without.attempts !== undefined &&
    row.with.attempts < row.without.attempts;
  return fewerAttempts ? 'keep' : 'off: no gain';
}

export function formatAb(rows: readonly AbRow[]): string {
  const pct = (r: AbRow['with']) =>
    `${r.correct}/${r.total} (${r.total ? Math.round((r.correct / r.total) * 100) : 0}%)`;
  const lines = ['With and without retrieval (the same cases, the same model):'];
  for (const row of rows) {
    const attempts =
      row.with.attempts !== undefined ? `, attempts ${row.without.attempts} -> ${row.with.attempts}` : '';
    lines.push(
      `  ${row.agent.padEnd(15)} ${pct(row.without).padEnd(12)} -> ${pct(row.with).padEnd(12)}${attempts}  ${abVerdict(row)}`,
    );
  }
  const kept = rows.filter((r) => abVerdict(r) === 'keep').map((r) => r.agent);
  lines.push('', `Suggested: RAG_AGENTS=${kept.length ? kept.join(',') : 'none'}`);
  return lines.join('\n');
}
