// Reflection (Phase 11, Sprint A1): the critic pass and its one retry. A scripted judge stands in for
// the model, so each test says exactly what the critic scored.
import { describe, expect, it } from 'vitest';
import {
  type Criterion,
  type CriticFeedback,
  feedbackNote,
  type Judgement,
  reflect,
  shortfalls,
} from '../src';

const rubric: Criterion[] = [
  { id: 'verdict-first', question: 'Does it open with a verdict?' },
  { id: 'evidence', question: 'Does it cite the failing step?' },
];

const scored = (verdict: number, evidence: number): Judgement => ({
  scores: [
    { criterion: 'verdict-first', score: verdict, reason: 'opens with the verdict' },
    { criterion: 'evidence', score: evidence, reason: 'names no failing step' },
  ],
  mean: (verdict + evidence) / 2,
  source: 'model',
});

/** A judge that answers from a list, one judgement per call, and records what it was shown. */
function scriptedJudge(judgements: Judgement[]) {
  const seen: string[] = [];
  const judge = async (_task: string, output: string): Promise<Judgement> => {
    seen.push(output);
    const next = judgements.shift();
    if (!next) throw new Error('the judge was asked more times than the test expected');
    return next;
  };
  return { judge, seen };
}

/** An agent that answers from a list and records the feedback it was given. */
function scriptedAgent(answers: string[]) {
  const feedback: (CriticFeedback | undefined)[] = [];
  const produce = async (f?: CriticFeedback): Promise<string> => {
    feedback.push(f);
    return answers.shift() ?? 'no more answers';
  };
  return { produce, feedback };
}

const task = 'Say why the checkout test failed.';

describe('reflect', () => {
  it('keeps the first answer without a retry when every criterion meets the gate', async () => {
    const agent = scriptedAgent(['Product bug: step 3 failed.']);
    const critic = scriptedJudge([scored(5, 4)]);
    const r = await reflect({ task, rubric, produce: agent.produce, critic: {}, judge: critic.judge });
    expect(r).toMatchObject({
      answer: 'Product bug: step 3 failed.',
      retried: false,
      kept: 1,
      reason: 'met the gate',
    });
    expect(agent.feedback).toEqual([undefined]);
  });

  it('retries once with the critic reasons and keeps the retry when it scores better', async () => {
    const agent = scriptedAgent(['Product bug.', 'Product bug: step 3, "Place order", got a 500.']);
    const critic = scriptedJudge([scored(5, 2), scored(5, 5)]);
    const r = await reflect({ task, rubric, produce: agent.produce, critic: {}, judge: critic.judge });

    expect(r).toMatchObject({
      retried: true,
      kept: 2,
      answer: 'Product bug: step 3, "Place order", got a 500.',
    });
    expect(r.judgement.mean).toBe(5);
    expect(agent.feedback[1]).toEqual({
      previous: 'Product bug.',
      shortfalls: [{ criterion: 'evidence', score: 2, reason: 'names no failing step' }],
    });
    expect(critic.seen).toEqual(['Product bug.', 'Product bug: step 3, "Place order", got a 500.']);
  });

  it('keeps the first answer when the retry scores no better', async () => {
    const agent = scriptedAgent(['first', 'second']);
    const critic = scriptedJudge([scored(4, 3), scored(3, 4)]);
    const r = await reflect({ task, rubric, produce: agent.produce, critic: {}, judge: critic.judge });
    expect(r).toMatchObject({ answer: 'first', retried: true, kept: 1 });
    expect(r.judgement.mean).toBe(3.5);
  });

  it('retries only once, however the retry scores', async () => {
    const agent = scriptedAgent(['first', 'second', 'third']);
    const critic = scriptedJudge([scored(1, 1), scored(2, 2)]);
    const r = await reflect({ task, rubric, produce: agent.produce, critic: {}, judge: critic.judge });
    expect(agent.feedback).toHaveLength(2);
    expect(r).toMatchObject({ answer: 'second', kept: 2 });
  });

  it('lets the first answer stand when there is no critic', async () => {
    const agent = scriptedAgent(['first']);
    const critic = scriptedJudge([{ scores: [], source: 'none', reason: 'no model configured' }]);
    const r = await reflect({ task, rubric, produce: agent.produce, critic: {}, judge: critic.judge });
    expect(r).toMatchObject({ answer: 'first', retried: false, reason: 'no critic: no model configured' });
  });

  it('does not trust an unscored retry', async () => {
    const agent = scriptedAgent(['first', 'second']);
    const critic = scriptedJudge([scored(2, 2), { scores: [], source: 'none', reason: 'bad JSON' }]);
    const r = await reflect({ task, rubric, produce: agent.produce, critic: {}, judge: critic.judge });
    expect(r).toMatchObject({ answer: 'first', retried: true, kept: 1 });
  });

  it('honours a lower gate', async () => {
    const agent = scriptedAgent(['first']);
    const critic = scriptedJudge([scored(3, 3)]);
    const r = await reflect({
      task,
      rubric,
      gate: 3,
      produce: agent.produce,
      critic: {},
      judge: critic.judge,
    });
    expect(r.retried).toBe(false);
  });

  it('falls back to the model judge, which without a model gives no critic', async () => {
    const r = await reflect({
      task,
      rubric,
      produce: async () => 'first',
      critic: { model: { label: 'off' } },
    });
    expect(r).toMatchObject({ answer: 'first', retried: false, reason: 'no critic: no model configured' });
  });
});

describe('shortfalls and feedbackNote', () => {
  it('lists the criteria under the gate, with the score and reason, for the agent to act on', () => {
    const gaps = shortfalls(scored(5, 2), 4);
    expect(gaps.map((g) => g.criterion)).toEqual(['evidence']);
    expect(feedbackNote({ shortfalls: gaps, previous: 'x' })).toBe(
      'A reviewer scored your answer and found these gaps:\n- evidence (2/5): names no failing step\nRevise your answer to close them. Keep what was right.',
    );
  });
});
