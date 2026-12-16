// The step-to-assertion map (Phase 11, Sprint A4): a generated spec wraps each step of the written
// test case in `test.step('<n>. …')`, and every expected result of that step must become at least
// one assertion inside it. This file builds the map from the spec's text, so a person (and the check
// that runs before any browser) can see which expected result is checked where, and which is not.
import { clip, type TestCase } from './schema';

/**
 * Appended to the generator's system prompt when the scenario is a written test case. It is trusted
 * text from this repository, unlike the test case itself, which the prompt shows as data.
 */
export const AUTOMATE_HINT = `The scenario is a written manual test case. Also:
- Wrap each numbered step in its own await test.step('<stepTitle>', async () => { ... }) with the scenario's stepTitle exactly, in the same order.
- Each expected result listed under a step becomes at least one await expect(...) inside that step's test.step; one assertion per expected result.
- Do the preconditions before the first step, outside the steps.
- Use the step's data as written, except passwords: sign in through the fixtures (loginFlow.loginAs('standard')), never with a password in the code.`;

/**
 * The title the spec gives step `n`, which the map looks for: "2. Add the backpack to the cart".
 * Not "Step 2: …": the lint rule playwright/valid-title refuses a test.step title that starts with "step".
 */
export function stepTitle(step: { n: number; action: string }): string {
  // Quotes and backticks would end the title's string early; the number is what the map reads.
  const action = clip(step.action.replace(/['"`\\]/g, ''), 80);
  return `${step.n}. ${action}`;
}

/** What the model is shown for a test case: the steps with their titles, and what each must check. */
export interface TestCaseScenario {
  title: string;
  preconditions: string[];
  steps: { stepTitle: string; action: string; data?: string; expected: string[] }[];
}

/**
 * The test case as a scenario for the generator. Expected results for the whole case are checked
 * after the last step, as the test case reader told the person when it showed the case back.
 */
export function testCaseScenario(tc: TestCase): TestCaseScenario {
  const last = tc.steps.length - 1;
  return {
    title: tc.title,
    preconditions: tc.preconditions,
    steps: tc.steps.map((s, i) => ({
      stepTitle: stepTitle(s),
      action: s.action,
      ...(s.data ? { data: s.data } : {}),
      expected: i === last ? [...s.expected, ...tc.expected] : s.expected,
    })),
  };
}

export interface StepAssertions {
  n: number;
  title: string;
  expected: string[];
  /** Whether the spec has a `test.step('<n>. …')` for this step. */
  found: boolean;
  /** The assertion lines inside the step, trimmed. */
  assertions: string[];
  /** At least one assertion for each expected result (always true for a step that expects nothing). */
  covered: boolean;
}

export interface AssertionMap {
  steps: StepAssertions[];
  expectedTotal: number;
  /** Expected results that have an assertion of their own, counted step by step. */
  expectedCovered: number;
  complete: boolean;
}

const STEP_START = /test\.step\(\s*(['"`])(\d+)\.\s/g;
const ASSERTION = /\bexpect(?:\.soft|\.poll)?\s*\(/;
const COMMENT = /^\s*(\/\/|\*|\/\*)/;

/** The code inside each `test.step('<n>. …')`, from its start to the next step's start. */
function stepBodies(code: string): Map<number, string> {
  const starts = [...code.matchAll(STEP_START)].map((m) => ({ n: Number(m[2]), at: m.index }));
  const bodies = new Map<number, string>();
  starts.forEach((s, i) => {
    const body = code.slice(s.at, starts[i + 1]?.at ?? code.length);
    // A step number written twice keeps both parts: the map is about the step, not one block.
    bodies.set(s.n, (bodies.get(s.n) ?? '') + body);
  });
  return bodies;
}

/** Reads a generated spec against its test case: which step asserts what. */
export function assertionMap(tc: TestCase, code: string): AssertionMap {
  const scenario = testCaseScenario(tc);
  const bodies = stepBodies(code);
  const steps = tc.steps.map((s, i): StepAssertions => {
    const body = bodies.get(s.n);
    const expected = scenario.steps[i]!.expected;
    const assertions = (body ?? '')
      .split('\n')
      .filter((l) => ASSERTION.test(l) && !COMMENT.test(l))
      .map((l) => clip(l, 160));
    return {
      n: s.n,
      title: scenario.steps[i]!.stepTitle,
      expected,
      found: body !== undefined,
      assertions,
      covered: assertions.length >= expected.length,
    };
  });
  const expectedTotal = steps.reduce((sum, s) => sum + s.expected.length, 0);
  const expectedCovered = steps.reduce((sum, s) => sum + Math.min(s.expected.length, s.assertions.length), 0);
  return {
    steps,
    expectedTotal,
    expectedCovered,
    complete: steps.every((s) => s.found && s.covered),
  };
}

/** What is missing, one line each, worded for the model's next attempt and for the person. */
export function assertionMapProblems(map: AssertionMap): string[] {
  return map.steps.flatMap((s) => {
    if (!s.found) return [`No test.step('${s.title}') was found: wrap step ${s.n} in one with that title.`];
    if (!s.covered)
      return [
        `Step ${s.n} expects ${s.expected.length} result(s) but has ${s.assertions.length} assertion(s): add an await expect(...) for each of: ${s.expected.join('; ')}.`,
      ];
    return [];
  });
}

/** The map as Markdown for the evidence pack: one row per step, each expected result with its check. */
export function formatAssertionMap(map: AssertionMap): string {
  const cell = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('|', '\\|');
  const rows = map.steps.map((s) => {
    let state = 'not covered';
    if (!s.found) state = 'missing step';
    else if (s.covered) state = 'covered';
    const expected = s.expected.length ? s.expected.map(cell).join('<br>') : '(nothing to check)';
    const checks = s.assertions.length ? s.assertions.map((a) => `\`${cell(a)}\``).join('<br>') : '-';
    return `| ${s.n} | ${expected} | ${checks} | ${state} |`;
  });
  return [
    `Expected results with an assertion: ${map.expectedCovered} of ${map.expectedTotal}.`,
    '',
    '| Step | Expected | Assertions | State |',
    '| ---- | -------- | ---------- | ----- |',
    ...rows,
  ].join('\n');
}
