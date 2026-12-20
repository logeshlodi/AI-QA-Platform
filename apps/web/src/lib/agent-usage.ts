// The agents page's token and cost section (Phase 12, Sprint I7): tokens per agent per night from
// the run log, and what the latest night would cost on each hosted model of the dated price list.
import type { TrendPoint } from '@aiqa/dashboard';
import {
  costOnEachModel,
  PRICE_LIST_AS_OF,
  tokenUsage,
  type DayUsage,
  type ModelCost,
  type UsageRecord,
} from '@aiqa/ai-agents';

export interface AgentUsageView {
  /** Tokens in and out per night, oldest first. */
  tokens: TrendPoint[];
  /** The latest night with tokens, agent by agent; absent before any model call recorded them. */
  latest?: DayUsage;
  /** The latest night's tokens priced on each model of the list, cheapest first. */
  costs: ModelCost[];
  pricesAsOf: string;
}

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

export function agentUsageView(records: readonly UsageRecord[], nights = 14): AgentUsageView {
  const days = tokenUsage(records, nights);
  const latest = days.at(-1);
  return {
    tokens: days.map((d) => ({ label: dayLabel(d.day), value: d.input + d.output })),
    latest,
    costs: latest ? costOnEachModel(latest) : [],
    pricesAsOf: PRICE_LIST_AS_OF,
  };
}
