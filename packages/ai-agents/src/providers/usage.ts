// Tokens per agent per night, and what the same runs would cost on each hosted model (Phase 12,
// Sprint I7). The run log records each model call's tokens; this sums them by day and agent, and
// prices one day's tokens on every model of the dated price list (prices.ts). The agents page and
// `aiqa agents cost` both read it.
import { PRICE_LIST, PRICE_LIST_AS_OF, type ModelPrice } from './prices';

/** The fields of a run log record this needs. */
export interface UsageRecord {
  agent: string;
  startedAt: string;
  model: string;
  tokens?: { input: number; output: number };
  costUsd?: number;
}

export interface Tokens {
  input: number;
  output: number;
}

export interface DayUsage {
  /** The UTC day, YYYY-MM-DD. The laptop's nightly starts and ends inside one UTC day. */
  day: string;
  input: number;
  output: number;
  /** Model calls that recorded tokens. */
  calls: number;
  /** What the calls cost as run, from their own costUsd (0 for a local model). */
  costUsd: number;
  byAgent: ({ agent: string; calls: number } & Tokens)[];
}

const dayOf = (iso: string) => iso.slice(0, 10);

/** Each day with recorded tokens, oldest first, at most the last `days`. Agents by most tokens first. */
export function tokenUsage(records: readonly UsageRecord[], days = 14): DayUsage[] {
  const byDay = new Map<string, Map<string, { calls: number } & Tokens>>();
  const cost = new Map<string, number>();
  for (const r of records) {
    if (!r.tokens || !/^\d{4}-\d{2}-\d{2}/.test(r.startedAt)) continue;
    const day = dayOf(r.startedAt);
    const agents = byDay.get(day) ?? new Map<string, { calls: number } & Tokens>();
    byDay.set(day, agents);
    const a = agents.get(r.agent) ?? { calls: 0, input: 0, output: 0 };
    agents.set(r.agent, a);
    a.calls++;
    a.input += r.tokens.input;
    a.output += r.tokens.output;
    cost.set(day, (cost.get(day) ?? 0) + (r.costUsd ?? 0));
  }
  return [...byDay.keys()]
    .sort((a, b) => a.localeCompare(b))
    .slice(-days)
    .map((day) => {
      const byAgent = [...byDay.get(day)!]
        .map(([agent, t]) => ({ agent, ...t }))
        .sort((a, b) => b.input + b.output - (a.input + a.output) || a.agent.localeCompare(b.agent));
      return {
        day,
        input: byAgent.reduce((n, a) => n + a.input, 0),
        output: byAgent.reduce((n, a) => n + a.output, 0),
        calls: byAgent.reduce((n, a) => n + a.calls, 0),
        costUsd: Math.round((cost.get(day) ?? 0) * 1_000_000) / 1_000_000,
        byAgent,
      };
    });
}

export interface ModelCost {
  /** The price list's key: provider and model, as the run log labels them. */
  model: string;
  provider: string;
  usd: number;
}

/** What `tokens` would cost on each model of the price list, cheapest first, to the cent's tenth. */
export function costOnEachModel(
  tokens: Tokens,
  prices: Readonly<Record<string, ModelPrice>> = PRICE_LIST,
): ModelCost[] {
  return Object.entries(prices)
    .map(([model, p]) => ({
      model,
      provider: model.split(':')[0]!,
      usd: Math.round(((tokens.input * p.input + tokens.output * p.output) / 1_000_000) * 1000) / 1000,
    }))
    .sort((a, b) => a.usd - b.usd || a.model.localeCompare(b.model));
}

const thousands = (n: number) => n.toLocaleString('en-US');

/** `aiqa agents cost`: one day's tokens by agent and its price on every model of the list. */
export function formatCost(day: DayUsage | undefined, asOf = PRICE_LIST_AS_OF): string {
  if (!day) return 'No model calls with tokens in the run log yet (.aiqa/agents/runs.jsonl).';
  const lines = [
    `${day.day}: ${day.calls} model calls, ${thousands(day.input)} tokens in and ${thousands(day.output)} out; as run they cost $${day.costUsd.toFixed(2)}.`,
    '',
    '| Agent | Calls | Tokens in | Tokens out |',
    '| --- | --- | --- | --- |',
    ...day.byAgent.map((a) => `| ${a.agent} | ${a.calls} | ${thousands(a.input)} | ${thousands(a.output)} |`),
    '',
    `The same tokens on each hosted model (prices as of ${asOf}, standard rates; src/providers/prices.ts):`,
    '',
    '| Model | Cost |',
    '| --- | --- |',
    ...costOnEachModel(day).map((c) => `| ${c.model} | $${c.usd.toFixed(3)} |`),
  ];
  return lines.join('\n');
}
