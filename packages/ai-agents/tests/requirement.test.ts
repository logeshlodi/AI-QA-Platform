// The requirement agent (Phase 11, Sprint A2): the parser finds the gaps, a search finds what covers
// each condition, and a model only words the questions. These tests run offline with scripted models.
import { describe, expect, it } from 'vitest';
import {
  AGENT_EVALS,
  analyseStory,
  covers,
  HANDOFF_CONTRACTS,
  MemoryRunLog,
  parseStory,
  questionProblems,
  renderRequirement,
  REQUIREMENT_CASES,
  type RetrievedPassage,
  type Retriever,
} from '../src';
import { scriptedModel } from './mock';

const model = (turns: Parameters<typeof scriptedModel>[0]) => ({
  label: 'scripted',
  model: scriptedModel(turns).model,
});

const CHECKOUT = REQUIREMENT_CASES.find((c) => c.id === 'checkout-details')!.story;

/** Good wordings of the checkout story's three gaps, in the parser's order. */
const GOOD = {
  questions: [
    {
      gap: 0,
      question: 'In AC2, what should the shopper see when the postal code is below 3 or above 10 characters?',
    },
    { gap: 1, question: 'In AC3, how soon after clicking Continue counts as "quickly"?' },
    { gap: 2, question: 'What should the shopper see when a required field is left empty?' },
  ],
};

const passage = (path: string, text: string, source = 'code'): RetrievedPassage => ({
  path,
  heading: path,
  source,
  trust: 'trusted',
  text,
  score: 0.03,
});

describe('analyseStory', () => {
  it('keeps the model wording when it passes every check, and hands on a valid story → conditions', async () => {
    const log = new MemoryRunLog();
    const report = await analyseStory(CHECKOUT, { model: model([{ answer: GOOD }]), log });
    expect(report.source).toBe('model');
    expect(report.conditions.questions).toEqual(GOOD.questions.map((q) => q.question));
    expect(report.conditions.gaps.map((g) => g.kind)).toEqual(['over-limit', 'vague', 'no-negative-path']);
    expect(HANDOFF_CONTRACTS['story-conditions'].safeParse(report.conditions).success).toBe(true);
    expect(log.records[0]).toMatchObject({ agent: 'requirement', source: 'model', prompt: 'requirement@1' });
  });

  it('puts back a condition id the model dropped, and keeps its wording', async () => {
    const noIds = {
      questions: [
        {
          gap: 0,
          question: 'What should the shopper see when the postal code is below 3 or above 10 characters?',
        },
        { gap: 1, question: 'How soon after clicking Continue counts as "quickly"?' },
        GOOD.questions[2]!,
      ],
    };
    const report = await analyseStory(CHECKOUT, { model: model([{ answer: noIds }]) });
    expect(report.source).toBe('model');
    expect(report.conditions.questions).toEqual([
      'AC2: What should the shopper see when the postal code is below 3 or above 10 characters?',
      'AC3: How soon after clicking Continue counts as "quickly"?',
      GOOD.questions[2]!.question,
    ]);
  });

  it('falls back to the rules questions when the model drops a quoted word or invents a number', async () => {
    const bad = {
      questions: [
        GOOD.questions[0]!,
        { gap: 1, question: 'In AC3, does Continue need to respond within 2 seconds?' },
        GOOD.questions[2]!,
      ],
    };
    const report = await analyseStory(CHECKOUT, { model: model([{ answer: bad }]) });
    expect(report.source).toBe('rules');
    expect(report.reason).toContain('gap 1: drops "quickly"');
    expect(report.reason).toContain('gap 1: numbers not in the story (2)');
    expect(report.conditions).toEqual(parseStory(CHECKOUT));
  });

  it('tells the model, next to each gap, the id and quoted words its question must keep', async () => {
    const scripted = scriptedModel([{ answer: GOOD }]);
    await analyseStory(CHECKOUT, { model: { label: 'scripted', model: scripted.model } });
    const sent = JSON.stringify(scripted.prompts[0]);
    const gapsJson = /<gaps>\\n([\s\S]*?)\\n<\/gaps>/.exec(sent)?.[1];
    expect(gapsJson).toBeDefined();
    const gaps = JSON.parse(JSON.parse(`"${gapsJson}"`)) as { keep: string[] }[];
    expect(gaps.map((g) => g.keep)).toEqual([['AC2'], ['AC3', 'quickly'], []]);
  });

  it('works with no model, and does not ask one when the story has no gaps', async () => {
    const offline = await analyseStory(CHECKOUT);
    expect(offline).toMatchObject({ source: 'rules', reason: 'no model configured', searched: false });

    const clean = `A user must be able to ask for a reset link, so that they can sign in again.
An expired link should show an error.`;
    const log = new MemoryRunLog();
    const none = await analyseStory(clean, { model: model([{ fail: 'must not be called' }]), log });
    expect(none.conditions.gaps).toEqual([]);
    expect(none.reason).toBe('no gaps, so no questions to word');
    expect(log.records).toEqual([]);
  });

  it('lists what covers each condition, and the conditions nothing covers yet', async () => {
    const queries: { query: string; sources?: readonly string[] }[] = [];
    const retriever: Retriever = async (query, options) => {
      queries.push({ query, sources: options?.sources });
      if (query.includes('postal code'))
        return [
          passage(
            'apps/web/tests/e2e/checkout.spec.ts',
            'the postal code field refuses 2 characters',
            'code',
          ),
          passage('docs/unrelated.md', 'how to install the stack'),
        ];
      return [passage('docs/unrelated.md', 'how to install the stack', 'docs')];
    };
    const report = await analyseStory(CHECKOUT, { retriever });
    expect(queries.every((q) => q.sources?.join() === 'docs,code,domain')).toBe(true);
    expect(report.coverage.find((c) => c.conditionId === 'AC2')!.passages).toEqual([
      {
        path: 'apps/web/tests/e2e/checkout.spec.ts',
        heading: 'apps/web/tests/e2e/checkout.spec.ts',
        source: 'code',
      },
    ]);
    expect(report.uncovered).toEqual(['AC3', 'AC4']);
    const markdown = renderRequirement(report);
    expect(markdown).toContain('Covered by `apps/web/tests/e2e/checkout.spec.ts`');
    expect(markdown).toContain(
      '**AC3** (rule): The Continue button should respond quickly. Nothing covers it yet.',
    );
  });

  it('says coverage is unknown when the repository was not searched', async () => {
    const markdown = renderRequirement(await analyseStory(CHECKOUT));
    expect(markdown).toMatch(/^# Checkout information\n\n## Questions before testing\n\n1\. In AC2/);
    expect(markdown).toContain('coverage is unknown');
  });
});

describe('questionProblems', () => {
  const gaps = parseStory(CHECKOUT).gaps;

  it('finds a missing, a doubled and an unknown gap, and a question that drops the quoted word', () => {
    expect(
      questionProblems(
        gaps,
        {
          questions: [
            GOOD.questions[0]!,
            GOOD.questions[0]!,
            { gap: 1, question: 'In AC3, how fast should Continue respond?' },
            { gap: 7, question: 'Is there a seventh gap at all?' },
          ],
        },
        CHECKOUT,
      ),
    ).toEqual([
      'two questions for gap 0',
      'question for gap 7, which does not exist',
      'gap 1: drops "quickly"',
      'no question for gap 2',
    ]);
  });

  it('needs a question mark', () => {
    const answer = {
      questions: GOOD.questions.map((q, i) => (i === 2 ? { ...q, question: 'Tell me.  Now' } : q)),
    };
    expect(questionProblems(gaps, answer, CHECKOUT)).toEqual(['gap 2: not a question']);
  });

  it("takes the rules' own questions as they are, a hint after the question mark included", () => {
    // The vague-word question ends with "A number or an exact result would do.": a model that keeps
    // the rules' wording keeps that sentence too (builds 22 and 23 refused it for this alone).
    const answer = { questions: gaps.map((g, i) => ({ gap: i, question: g.question })) };
    expect(gaps.some((g) => !g.question.trim().endsWith('?'))).toBe(true);
    expect(questionProblems(gaps, answer, CHECKOUT)).toEqual([]);
  });
});

describe('covers', () => {
  const condition = parseStory(CHECKOUT).conditions[1]!;
  it('needs two keywords in common, so a passage on another subject does not count', () => {
    expect(covers(condition, 'postal code must have 3 to 10 characters')).toBe(true);
    expect(covers(condition, 'the postal service')).toBe(false);
  });
});

describe('requirement eval', () => {
  const evaluation = AGENT_EVALS.find((e) => e.agent === 'requirement')!;

  it('passes its gate offline with answers that keep every check', async () => {
    // One good wording per story: the rules' own questions, cut at their question mark and re-phrased
    // lightly, in the cases' order.
    const turns = REQUIREMENT_CASES.map((c) => ({
      answer: {
        questions: parseStory(c.story).gaps.map((g, i) => ({
          gap: i,
          question: `Please confirm: ${g.question.split('?')[0]!}?`,
        })),
      },
    }));
    const report = await evaluation.run({ model: model(turns) });
    expect(report.total).toBe(REQUIREMENT_CASES.length);
    expect(report.accuracy).toBeGreaterThanOrEqual(evaluation.gate);
  });
});
