// The test case every reader produces (Phase 11, Sprint A4): whatever a person pastes (manual steps,
// Gherkin, a CSV or Excel sheet, a TestRail or Xray export) becomes this one shape, and it is shown
// back to them before anything is generated from it. The generator, the step-to-assertion map and
// the evals all read this shape, so a reader that drifts is refused here, at the boundary.
import { z } from 'zod';

/** Where a test case came from. `csv` and `excel` are sheets with no tool's own column names. */
export const TESTCASE_FORMATS = ['plain', 'gherkin', 'csv', 'excel', 'testrail', 'xray'] as const;
export type TestCaseFormat = (typeof TESTCASE_FORMATS)[number];

const line = (max: number) => z.string().trim().min(1).max(max);

/** One thing the tester does, the data it uses and what they should then see. */
export const testStepSchema = z.object({
  n: z.number().int().min(1),
  action: line(500),
  data: line(500).optional(),
  expected: z.array(line(500)).max(10),
});
export type TestStep = z.infer<typeof testStepSchema>;

export const testCaseSchema = z.object({
  version: z.literal(1),
  /** The tool's own id (C123, PROJ-42) or one made from the title; also the folder name for its files. */
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, 'an id is letters, digits, dots, - and _'),
  title: line(200),
  format: z.enum(TESTCASE_FORMATS),
  /** The file it was read from, or "paste". */
  source: line(300),
  /** A web address named in the case, the page the test opens. */
  url: z.url().max(500).optional(),
  preconditions: z.array(line(500)).max(20),
  steps: z.array(testStepSchema).min(1).max(50),
  /** Expected results that belong to the whole case rather than to one step. */
  expected: z.array(line(500)).max(20),
  tags: z.array(z.string().regex(/^@?[\w.:-]{1,40}$/)).max(20),
  /** What the reader could not place or thinks is missing, shown back to the person. */
  notes: z.array(line(300)).max(20),
});
export type TestCase = z.infer<typeof testCaseSchema>;

/** The parts a reader fills in; read.ts adds the version, a checked id and the notes everyone gets. */
export type TestCaseDraft = Omit<TestCase, 'version' | 'id' | 'notes'> & { id?: string; notes?: string[] };

/** A file or paste longer than this is a test suite, not a few test cases: split it first. */
export const MAX_TESTCASE_INPUT = 200_000;
/** Test cases read from one file at most. */
export const MAX_TESTCASES = 200;

/** Cuts a line to `max` characters, ending with an ellipsis when it was longer. */
export function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** An id from a title: lower case words joined by hyphens, at most 60 characters. */
export function idFromTitle(title: string): string {
  const words = title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('-')
    .slice(0, 60)
    .replace(/-$/, '');
  return words || 'test-case';
}

/** The first http(s) address in a piece of text, without the punctuation that ends a sentence. */
export function firstUrl(text: string): string | undefined {
  let found = /\bhttps?:\/\/[^\s<>"')\]]+/i.exec(text)?.[0];
  if (!found) return undefined;
  // Trailing punctuation is cut one character at a time: a /[.,!?]+$/ pattern would be tried at every
  // run of punctuation inside the address, which is slow on text full of them (CodeQL js/polynomial-redos).
  while (found && '.,;:!?'.includes(found.at(-1)!)) found = found.slice(0, -1);
  // An address longer than the schema keeps is not a page to open; the case is read without one.
  if (!found || found.length > 500) return undefined;
  try {
    return new URL(found).toString();
  } catch {
    // Not a web address after all ("http://" alone): the case simply names no page.
    return undefined;
  }
}

/** Words a manual tester starts a checking step with: the rest of the line is what they expect. */
export const CHECK_VERB =
  /^(?:verify|check|confirm|ensure|assert|validate|observe|expect)(?:\s+that)?\s+(.+)$/i;

/** Splits "Click Add -> the badge shows 1" (or =>, →, "Expected:") into the action and the result. */
export function splitExpected(text: string): { action: string; expected?: string } {
  const m = /^(.*?)\s*(?:->|=>|→|\|\s*expected(?: results?)?\s*:|\bexpected(?: results?)?\s*:)\s*(.+)$/i.exec(
    text,
  );
  if (!m || !m[1]!.trim()) return { action: text.trim() };
  return { action: m[1]!.trim(), expected: m[2]!.trim() };
}
