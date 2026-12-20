// Hallucination check for every agent (Phase 12, Sprint I7). The run reporter has thrown away
// summaries with numbers that are not in its facts since Phase 10; this generalises that check to
// names, numbers and selectors and runs it on every model answer, in runAgent, before the agent uses
// the answer. Something the model wrote that appears nowhere in what it was given (the system
// prompt, the prompt, every tool result) is "ungrounded": the model made it up, or copied it wrongly.
//
// The check measures; it does not decide. Each agent keeps its own rules for what it throws away (the
// reporter's numbers, the requirement agent's numbers, the story generator's wording); runAgent
// records what it found on the run, the run log keeps it, and the eval prints the count per agent.

/** What one answer holds that its input does not. Each list is distinct values, at most 10 kept. */
export interface Ungrounded {
  /** All distinct ungrounded values found, across the three kinds. */
  count: number;
  numbers: string[];
  /** Quoted text: a button's name, a test's title, a field label. */
  names: string[];
  /** Playwright locators and test ids: getByRole('button', { name: 'x' }), [data-test="x"]. */
  selectors: string[];
}

export interface GroundingOptions {
  /** Numbers that are always fine (counts, step numbers). Default 0 to 10. */
  smallNumbers?: number;
}

const KEEP = 10;

/** Every string value inside an answer, depth first; keys and plain numbers are not text it wrote. */
export function textsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) textsOf(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) textsOf(v, out);
  return out;
}

const NUMBER = /\d+(?:\.\d+)?/g;
// Quoted text, 2 to 60 characters on one line. A single quote counts only away from letters, so the
// apostrophes in "don't" and "it's" are not read as quotes.
const DOUBLE_QUOTED = /["“`]([^"”`\n]{2,60})["”`]/g;
const SINGLE_QUOTED = /(?<![A-Za-z])['‘]([^'’\n]{2,60})['’](?![A-Za-z])/g;
const LOCATOR = /getBy(?:Role|Text|Label|Placeholder|AltText|Title|TestId)\(\s*['"`]([^'"`\n]{1,80})['"`]/g;
const LOCATOR_NAME = /\bname:\s*['"`]([^'"`\n]{1,80})['"`]/g;
const TEST_ID = /data-test(?:id)?=["']([^"'\n]{1,80})["']/g;
const ROLES = new Set(
  'button link textbox checkbox radio combobox listbox option heading img list listitem row cell table tab tabpanel dialog alert navigation main region menu menuitem banner searchbox spinbutton switch slider progressbar status'.split(
    ' ',
  ),
);

const matches = (re: RegExp, text: string) => [...text.matchAll(re)].map((m) => m[1]!.trim());

/**
 * What an answer holds that none of its sources does. `sources` is everything the model was given:
 * the system prompt, the prompt and each tool result, as text.
 */
export function findUngrounded(
  answer: unknown,
  sources: readonly string[],
  options: GroundingOptions = {},
): Ungrounded {
  const source = sources.join('\n');
  const lower = source.toLowerCase();
  const sourceNumbers = new Set((source.match(NUMBER) ?? []).flatMap((n) => [n, String(Number(n))]));
  const small = options.smallNumbers ?? 10;
  const numbers = new Set<string>();
  const names = new Set<string>();
  const selectors = new Set<string>();
  const inSource = (s: string) => lower.includes(s.toLowerCase());

  for (const text of textsOf(answer)) {
    const located = new Set<string>();
    for (const value of [
      ...matches(LOCATOR, text),
      ...matches(LOCATOR_NAME, text),
      ...matches(TEST_ID, text),
    ]) {
      located.add(value);
      if (value && !ROLES.has(value) && !inSource(value)) selectors.add(value);
    }
    for (const value of [...matches(DOUBLE_QUOTED, text), ...matches(SINGLE_QUOTED, text)]) {
      if (!value || ROLES.has(value) || inSource(value)) continue;
      // The quotes around a locator ('[data-test="zip"]') are part of the locator, not a name.
      if ([...located].some((l) => value.includes(l))) continue;
      names.add(value);
    }
    for (const n of text.match(NUMBER) ?? []) {
      if (Number(n) <= small || sourceNumbers.has(n) || sourceNumbers.has(String(Number(n)))) continue;
      numbers.add(n);
    }
  }
  return {
    count: numbers.size + names.size + selectors.size,
    numbers: [...numbers].slice(0, KEEP),
    names: [...names].slice(0, KEEP),
    selectors: [...selectors].slice(0, KEEP),
  };
}

/** One line for a person: "2 ungrounded: numbers 47; names 'Checkout now'". */
export function describeUngrounded(u: Ungrounded): string {
  if (!u.count) return 'nothing ungrounded';
  const parts = [
    u.numbers.length ? `numbers ${u.numbers.join(', ')}` : '',
    u.names.length ? `names ${u.names.map((n) => `'${n}'`).join(', ')}` : '',
    u.selectors.length ? `selectors ${u.selectors.map((n) => `'${n}'`).join(', ')}` : '',
  ].filter(Boolean);
  return `${u.count} ungrounded: ${parts.join('; ')}`;
}

/** The count an eval prints: model answers seen, and what they held that their input did not. */
export interface GroundingTally {
  answers: number;
  ungrounded: number;
  /** Answers with at least one ungrounded value. */
  withUngrounded: number;
}

interface LogLike<R> {
  write(record: R): void;
  read(limit?: number): R[];
}

/**
 * A run log that passes every record on and counts what the model answers held that their input did
 * not, for the eval of one agent. Rules-only answers are not counted: no model wrote them.
 */
export function tallyUngrounded<R extends { source: string; ungrounded?: { count: number } }>(
  inner: LogLike<R>,
): { log: LogLike<R>; tally: GroundingTally } {
  const tally: GroundingTally = { answers: 0, ungrounded: 0, withUngrounded: 0 };
  return {
    tally,
    log: {
      write(record) {
        if (record.source === 'model') {
          tally.answers++;
          const n = record.ungrounded?.count ?? 0;
          tally.ungrounded += n;
          if (n) tally.withUngrounded++;
        }
        inner.write(record);
      },
      read: (limit) => inner.read(limit),
    },
  };
}

/** The eval's line: "hallucination check: 2 of 9 model answers held 3 values not in their input". */
export function formatTally(t: GroundingTally): string {
  if (!t.answers) return 'hallucination check: no model answers to check';
  if (!t.ungrounded) return `hallucination check: all ${t.answers} model answers grounded in their input`;
  return `hallucination check: ${t.withUngrounded} of ${t.answers} model answers held ${t.ungrounded} value(s) not in their input (names, numbers, selectors; see aiqa agents log)`;
}
