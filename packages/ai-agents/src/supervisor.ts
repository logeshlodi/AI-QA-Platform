// The supervisor (Phase 11, Sprint A1): one agent hands parts of a task to others, through the
// hand-off contracts, inside one shared budget. Each sub-agent declares the hand-off it accepts and
// the one it gives back; both are checked at the boundary, so a sub-agent that drifts is refused
// where it drifted, and the supervisor sees the refusal as a result it can act on.
import { checkHandoff, type Handoff } from './handoffs';

/** The budget the whole supervised task shares, sub-agents included. */
export interface SharedBudget {
  /** Hand-offs in all. Default 8. */
  maxDelegations?: number;
  /** Model tokens in all, as sub-agents report them. Default 100,000, the runtime's own default. */
  maxTokens?: number;
}

/** What a sub-agent is told of the budget when it starts, so it can stop early rather than overrun. */
export interface BudgetLeft {
  delegations: number;
  tokens: number;
}

export interface SubAgent {
  name: string;
  /** The hand-off its input must match. */
  accepts: Handoff;
  /** The hand-off its output must match. */
  gives: Handoff;
  run(input: unknown, left: BudgetLeft): Promise<{ output: unknown; tokens: number }>;
}

/** One hand-off as the supervisor sees it afterwards. */
export interface Delegation {
  to: string;
  status: 'ok' | 'refused-input' | 'refused-output' | 'failed';
  output?: unknown;
  error?: string;
  tokens: number;
}

/** The supervisor's next move: hand a part to a sub-agent, or finish with an answer. */
export type SupervisorMove = { to: string; input: unknown } | { done: true; answer: unknown };

/**
 * Chooses the next move from what has happened so far. Rules or a model; a model's move is outside
 * data, so an unknown sub-agent name is refused like any other bad move.
 */
export type Decide = (history: readonly Delegation[]) => Promise<SupervisorMove>;

export interface SuperviseResult {
  status: 'done' | 'budget' | 'failed';
  answer?: unknown;
  delegations: Delegation[];
  tokensUsed: number;
  /** Why the task stopped, when it did not finish. */
  reason?: string;
}

export async function supervise(options: {
  subAgents: readonly SubAgent[];
  decide: Decide;
  budget?: SharedBudget;
}): Promise<SuperviseResult> {
  const maxDelegations = options.budget?.maxDelegations ?? 8;
  const maxTokens = options.budget?.maxTokens ?? 100_000;
  const byName = new Map(options.subAgents.map((a) => [a.name, a]));
  const delegations: Delegation[] = [];
  let tokensUsed = 0;
  const stop = (status: SuperviseResult['status'], reason: string): SuperviseResult => ({
    status,
    delegations,
    tokensUsed,
    reason,
  });

  for (;;) {
    const move = await options.decide(delegations);
    if ('done' in move) return { status: 'done', answer: move.answer, delegations, tokensUsed };
    if (delegations.length >= maxDelegations)
      return stop('budget', `the hand-off budget (${maxDelegations}) ran out`);
    if (tokensUsed >= maxTokens) return stop('budget', `the token budget (${maxTokens}) ran out`);
    const agent = byName.get(move.to);
    if (!agent) return stop('failed', `there is no sub-agent called "${move.to}"`);

    const left = { delegations: maxDelegations - delegations.length - 1, tokens: maxTokens - tokensUsed };
    const delegation = await delegate(agent, move.input, left);
    delegations.push(delegation);
    tokensUsed += delegation.tokens;
  }
}

/** One hand-off, checked on the way in and on the way out. Never throws: the supervisor decides. */
async function delegate(agent: SubAgent, input: unknown, left: BudgetLeft): Promise<Delegation> {
  const base = { to: agent.name, tokens: 0 };
  try {
    checkHandoff(agent.accepts, input);
  } catch (error) {
    return { ...base, status: 'refused-input', error: messageOf(error) };
  }
  let ran: { output: unknown; tokens: number };
  try {
    ran = await agent.run(input, left);
  } catch (error) {
    return { ...base, status: 'failed', error: messageOf(error) };
  }
  // Tokens spent count against the budget even when the output is refused: they were spent.
  const tokens = Math.max(0, Math.round(ran.tokens));
  try {
    return { to: agent.name, status: 'ok', output: checkHandoff(agent.gives, ran.output), tokens };
  } catch (error) {
    return { to: agent.name, status: 'refused-output', error: messageOf(error), tokens };
  }
}

function messageOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 2000);
}
