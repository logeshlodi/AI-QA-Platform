// Reflection (Phase 11, Sprint A1): a critic pass after an agent answers. The judge scores the answer
// against the agent's rubric; when it falls short, the agent gets one more try with the critic's
// reasons, and the better of the two answers is kept. One retry only: a second critic loop costs
// more model calls and, on a weak local model, tends to trade one gap for another.
import { type AgentCallOptions } from './agent-call';
import { type Criterion, type CriterionScore, judge as judgeWithModel, type Judgement } from './judge';

/** What the critic told the agent to fix, passed to its second try. */
export interface CriticFeedback {
  /** The criteria that scored under the gate, with the critic's reason for each. */
  shortfalls: CriterionScore[];
  /** The first answer, so the agent can revise it rather than start again. */
  previous: string;
}

export interface ReflectOptions {
  /** The task as the agent was given it; the critic judges against it. */
  task: string;
  rubric: readonly Criterion[];
  /** Produces an answer; called again with feedback for the one retry. */
  produce: (feedback?: CriticFeedback) => Promise<string>;
  /** A criterion scoring under this (1 to 5) asks for the retry. Default 4. */
  gate?: number;
  /** The model and log for the critic. */
  critic: AgentCallOptions;
  /** For tests: replaces the model-backed judge. */
  judge?: typeof judgeWithModel;
}

export interface ReflectResult {
  answer: string;
  /** The judgement of the answer kept. */
  judgement: Judgement;
  retried: boolean;
  /** Which try was kept, 1 or 2. */
  kept: 1 | 2;
  /** Why there was no retry, when there was none. */
  reason?: string;
}

/** The criteria under the gate. Exported for its unit test. */
export function shortfalls(judgement: Judgement, gate: number): CriterionScore[] {
  return judgement.scores.filter((s) => s.score < gate);
}

/** Writes the critic's reasons as a note the agent can act on. Exported for its unit test. */
export function feedbackNote(feedback: CriticFeedback): string {
  const lines = feedback.shortfalls.map((s) => `- ${s.criterion} (${s.score}/5): ${s.reason}`);
  return `A reviewer scored your answer and found these gaps:\n${lines.join('\n')}\nRevise your answer to close them. Keep what was right.`;
}

/**
 * Runs the agent, has the critic score the answer, and retries once if any criterion is under the
 * gate. Without a critic (no model, or an unusable verdict) the first answer stands: reflection can
 * improve an answer but must never block one.
 */
export async function reflect(options: ReflectOptions): Promise<ReflectResult> {
  const gate = options.gate ?? 4;
  const score = options.judge ?? judgeWithModel;
  const first = await options.produce();
  const firstJudgement = await score(options.task, first, options.rubric, options.critic);
  if (firstJudgement.source === 'none')
    return {
      answer: first,
      judgement: firstJudgement,
      retried: false,
      kept: 1,
      reason: `no critic: ${firstJudgement.reason ?? 'unknown'}`,
    };

  const gaps = shortfalls(firstJudgement, gate);
  if (gaps.length === 0)
    return { answer: first, judgement: firstJudgement, retried: false, kept: 1, reason: 'met the gate' };

  const second = await options.produce({ shortfalls: gaps, previous: first });
  const secondJudgement = await score(options.task, second, options.rubric, options.critic);
  // Keep the retry only when the critic says it is better; an unscored retry is not evidence.
  const better =
    secondJudgement.source === 'model' && (secondJudgement.mean ?? 0) > (firstJudgement.mean ?? 0);
  return better
    ? { answer: second, judgement: secondJudgement, retried: true, kept: 2 }
    : { answer: first, judgement: firstJudgement, retried: true, kept: 1 };
}
