// The supervisor (Phase 11, Sprint A1): hand-offs to sub-agents through the contracts, inside one
// shared budget. The sub-agents and the supervisor's decisions are scripted, so each test says
// exactly what was handed where.
import { describe, expect, it } from 'vitest';
import { type Delegation, type Decide, type SubAgent, supervise, type SupervisorMove } from '../src';

const failure = {
  runId: 'ci-1234',
  test: { title: 'cart badge shows 1', file: 'tests/cart.spec.ts' },
  error: 'expect(locator).toHaveText(expected) failed',
  attempts: 3,
  passedOnRetry: 0,
  evidence: { trace: 'data/trace.zip' },
};
const healDecision = {
  next: 'heal',
  label: 'test',
  reason: 'The button lost its test id.',
  evidence: ['trace: locator #add not found'],
};

/** A triage sub-agent that answers with the given output and token count, and records its inputs. */
function triageAgent(output: unknown = healDecision, tokens = 1200) {
  const inputs: unknown[] = [];
  const agent: SubAgent = {
    name: 'triage',
    accepts: 'run-triage',
    gives: 'triage-next',
    run: async (input, left) => {
      inputs.push({ input, left });
      return { output, tokens };
    },
  };
  return { agent, inputs };
}

/** A supervisor that plays its moves in order, then finishes with the last delegation's output. */
function scripted(moves: SupervisorMove[]): Decide {
  return async (history: readonly Delegation[]) =>
    moves.shift() ?? { done: true, answer: history.at(-1)?.output ?? null };
}

describe('supervise', () => {
  it('hands a failure to triage and finishes with its checked decision', async () => {
    const { agent, inputs } = triageAgent();
    const r = await supervise({ subAgents: [agent], decide: scripted([{ to: 'triage', input: failure }]) });
    expect(r.status).toBe('done');
    expect(r.answer).toEqual(healDecision);
    expect(r.tokensUsed).toBe(1200);
    expect(r.delegations).toEqual([{ to: 'triage', status: 'ok', output: healDecision, tokens: 1200 }]);
    expect(inputs[0]).toMatchObject({ left: { delegations: 7, tokens: 100_000 } });
  });

  it('refuses input that breaks the sub-agent contract, without running it', async () => {
    const { agent, inputs } = triageAgent();
    const r = await supervise({
      subAgents: [agent],
      decide: scripted([{ to: 'triage', input: { ...failure, attempts: 0 } }]),
    });
    expect(inputs).toEqual([]);
    expect(r.delegations[0]).toMatchObject({ status: 'refused-input', tokens: 0 });
    expect(r.delegations[0]!.error).toContain('The run-triage hand-off was refused:\n- attempts:');
  });

  it('refuses output that breaks the contract, and still counts the tokens it spent', async () => {
    // A product failure cannot be "healed" away: the triage-next contract refuses that pairing.
    const { agent } = triageAgent({ ...healDecision, label: 'product' }, 900);
    const r = await supervise({ subAgents: [agent], decide: scripted([{ to: 'triage', input: failure }]) });
    expect(r.delegations[0]).toMatchObject({ status: 'refused-output', tokens: 900 });
    expect(r.tokensUsed).toBe(900);
    expect(r.answer).toBeNull();
  });

  it('records a sub-agent that throws as failed and lets the supervisor carry on', async () => {
    const broken: SubAgent = {
      name: 'triage',
      accepts: 'run-triage',
      gives: 'triage-next',
      run: async () => {
        throw new Error('the model timed out');
      },
    };
    const seen: Delegation[][] = [];
    const r = await supervise({
      subAgents: [broken],
      decide: async (history) => {
        seen.push([...history]);
        return history.length === 0 ? { to: 'triage', input: failure } : { done: true, answer: 'gave up' };
      },
    });
    expect(seen[1]![0]).toMatchObject({ status: 'failed', error: 'the model timed out' });
    expect(r).toMatchObject({ status: 'done', answer: 'gave up' });
  });

  it('stops when the hand-off budget runs out', async () => {
    const { agent } = triageAgent();
    const r = await supervise({
      subAgents: [agent],
      budget: { maxDelegations: 2 },
      decide: async () => ({ to: 'triage', input: failure }),
    });
    expect(r.delegations).toHaveLength(2);
    expect(r).toMatchObject({ status: 'budget', reason: 'the hand-off budget (2) ran out' });
  });

  it('stops when the shared token budget runs out, and tells each sub-agent what is left', async () => {
    const { agent, inputs } = triageAgent(healDecision, 600);
    const r = await supervise({
      subAgents: [agent],
      budget: { maxTokens: 1000 },
      decide: async () => ({ to: 'triage', input: failure }),
    });
    expect(r).toMatchObject({
      status: 'budget',
      reason: 'the token budget (1000) ran out',
      tokensUsed: 1200,
    });
    expect(inputs.map((i) => (i as { left: { tokens: number } }).left.tokens)).toEqual([1000, 400]);
  });

  it('refuses a move to a sub-agent that does not exist', async () => {
    const { agent } = triageAgent();
    const r = await supervise({ subAgents: [agent], decide: scripted([{ to: 'deploy', input: {} }]) });
    expect(r).toMatchObject({ status: 'failed', reason: 'there is no sub-agent called "deploy"' });
  });
});
