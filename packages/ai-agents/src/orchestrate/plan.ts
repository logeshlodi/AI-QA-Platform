// The orchestrated run's plan (Phase 11, Sprint A3): one story in, nine steps out, from the
// requirement to the release note. The steps are fixed; what each one does depends on what the
// steps before it found. A step id is also its kind, so a run's results read by name.
//
// The test plan here is written by rules from the story's own conditions: every condition with an
// outcome becomes a scenario (its Given and When steps, then its Then steps as what to check). The
// model planner (`aiqa agents plan`) reads a live page instead; this one needs neither a browser nor
// a model, so the run works with AI off.
import { checkHandoff, type ConditionsPlan, type StoryConditions } from '../handoffs';
import type { TestPlan } from '../planner/agent';
import type { WorkflowPlan } from '../workflow';

/** The steps, in the order they run. */
export const ORCHESTRATION_STEPS = [
  'requirement',
  'plan',
  'generate',
  'execute',
  'triage',
  'bug',
  'heal',
  'report',
  'release',
] as const;
export type OrchestrationStep = (typeof ORCHESTRATION_STEPS)[number];

/** What each step is for, as a person reads it in the plan and on the run page. */
export const STEP_PURPOSE: Record<OrchestrationStep, string> = {
  requirement: 'Read the story: its testable conditions, its gaps and what in the repository covers it',
  plan: 'Turn each condition with an outcome into a test scenario',
  generate: 'Write a spec for each scenario and keep only the ones that pass',
  execute: "Run the story's specs, riskiest first",
  triage: 'Decide why each failure failed: product, test, flaky or environment',
  bug: 'Write a bug report for each product failure',
  heal: 'Propose locator fixes for failures the tests caused',
  report: 'Summarise the run',
  release: 'Decide go or no-go from every step',
};

/** Steps that change something outside the run's own folder, so a person agrees to each first. */
export const RISKY_STEPS: readonly OrchestrationStep[] = ['generate', 'execute'];

export interface OrchestrationInput {
  /** The story's text: Gherkin, Markdown or plain text. */
  story: string;
  /** The story's title, for the goal; the parser's title is used when absent. */
  title?: string;
  /** Specs to run besides the generated ones: existing specs that test the story. */
  specs?: string[];
  /**
   * Whether the generate step will write spec files. Default true. With no generator (no model) it
   * writes nothing, so it needs no one's agreement and is not marked risky.
   */
  writesSpecs?: boolean;
  /**
   * Whether the bug step files each report in a tracker (Jira or Azure Boards). Default false: the
   * step only writes Markdown in the run's folder. Filing reaches outside the run, so it is risky.
   */
  filesBugs?: boolean;
}

/** The plan for one story. Its steps run in order; the run's checkpoint holds the story itself. */
export function orchestrationPlan(input: OrchestrationInput): WorkflowPlan {
  const title = (input.title ?? 'the story').slice(0, 160);
  return {
    goal: `From the story "${title}" to a release note`,
    steps: ORCHESTRATION_STEPS.map((kind) => ({
      id: kind,
      kind,
      input:
        kind === 'requirement'
          ? { story: input.story }
          : kind === 'execute'
            ? { specs: input.specs ?? [] }
            : {},
      why: STEP_PURPOSE[kind],
      risky:
        (RISKY_STEPS.includes(kind) && (kind !== 'generate' || input.writesSpecs !== false)) ||
        (kind === 'bug' && input.filesBugs === true),
    })),
  };
}

/** The planner's limits (planSchema): at most 6 scenarios, 10 steps and 6 expected results each. */
const MAX_SCENARIOS = 6;
const MAX_STEPS = 10;
const MAX_EXPECTED = 6;

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** A scenario's title: the words before the first "given", or the condition's opening words. */
function scenarioTitle(text: string): string {
  const named = /^([^:]{3,120}):\s*given\b/i.exec(text)?.[1];
  return clip(named ?? text, 120).padEnd(3, '.');
}

/**
 * The conditions → plan hand-off by rules: one scenario per condition that has an outcome to check,
 * up to the planner's six. A condition without an outcome (a "should" sentence the parser could not
 * split) or past the sixth is listed as uncovered, with why, so the release note can say so.
 */
export function planFromConditions(conditions: StoryConditions): ConditionsPlan {
  const scenarios: TestPlan['scenarios'] = [];
  const coverage: ConditionsPlan['coverage'] = [];
  const uncovered: ConditionsPlan['uncovered'] = [];
  for (const c of conditions.conditions) {
    const expected = c.outcome.map((o) => clip(o, 200)).filter((o) => o.length >= 2);
    if (expected.length === 0) {
      uncovered.push({ conditionId: c.id, why: 'it names no outcome a test can check' });
      continue;
    }
    if (scenarios.length >= MAX_SCENARIOS) {
      uncovered.push({ conditionId: c.id, why: `the plan holds ${MAX_SCENARIOS} scenarios; plan it next` });
      continue;
    }
    const steps = [...c.given, ...c.when].map((s) => clip(s, 200)).filter((s) => s.length >= 2);
    coverage.push({ conditionId: c.id, scenarios: [scenarios.length] });
    scenarios.push({
      title: scenarioTitle(c.text),
      // A condition with only a Then still needs a step to start from: its own words.
      steps: (steps.length ? steps : [clip(c.text, 200)]).slice(0, MAX_STEPS),
      expected: expected.slice(0, MAX_EXPECTED),
    });
  }
  const title = clip(conditions.story.title, 100).padEnd(3, '.');
  const overview = scenarios.length
    ? `${scenarios.length} scenario(s) from the conditions of "${clip(conditions.story.title, 120)}", one per condition with an outcome.`
    : `No condition of "${clip(conditions.story.title, 120)}" names an outcome a test can check yet.`;
  // planSchema needs at least one scenario; a story with none gets a placeholder that says so, and
  // every condition stays listed as uncovered, so nothing is generated from it.
  const plan: TestPlan = {
    title,
    overview,
    scenarios: scenarios.length
      ? scenarios
      : [
          {
            title: 'Nothing to test yet',
            steps: ['Answer the questions the story raises'],
            expected: ['A condition with an outcome'],
          },
        ],
  };
  return checkHandoff('conditions-plan', {
    story: clip(conditions.story.title, 160),
    plan,
    coverage,
    uncovered,
  });
}

/** True when the plan is the placeholder for a story with nothing to test. */
export function planIsEmpty(plan: ConditionsPlan): boolean {
  return plan.coverage.length === 0;
}

/** The plan as Markdown: each scenario with the conditions it covers, then what is not covered. */
export function renderConditionsPlan(p: ConditionsPlan): string {
  const lines = [`# Test plan: ${p.story}`, '', p.plan.overview, ''];
  if (!planIsEmpty(p))
    p.plan.scenarios.forEach((s, i) => {
      const covers = p.coverage.filter((c) => c.scenarios.includes(i)).map((c) => c.conditionId);
      lines.push(`## ${i + 1}. ${s.title}${covers.length ? ` (${covers.join(', ')})` : ''}`, '');
      lines.push('Steps:', ...s.steps.map((x, n) => `${n + 1}. ${x}`), '');
      lines.push('Expected:', ...s.expected.map((x) => `- ${x}`), '');
    });
  if (p.uncovered.length) {
    lines.push('## Not covered', '');
    for (const u of p.uncovered) lines.push(`- ${u.conditionId}: ${u.why}`);
    lines.push('');
  }
  return lines.join('\n');
}
