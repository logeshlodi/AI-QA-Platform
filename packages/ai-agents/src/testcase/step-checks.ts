// Whether each step of a generated spec does and checks what its test case says, in plain code. A spec
// can pass its run and prove nothing: the checks here caught a sorted list "checked" by a row found by
// its name, and a step "checked" by the error of the next one (28 Dec 2026). Where the test case gives
// a text word for word, the right check is written here instead of asked for again.
import { testCaseScenario } from './assertions';
import type { TestCase, TestStep } from './schema';
import { type SiteApi, usesUnknownMember } from './site-api';

/** Steps that do something to the page; "Look at …" and "Read …" only check it. */
const ACTIONS =
  'click|double-click|press|tap|add|remove|open|type|enter|fill|tick|untick|select|choose|sort|check out|send|clear|change|edit|delete';
export const ACTS = new RegExp(String.raw`^\W*(?:(?:I|the user) )?(?:${ACTIONS})s?\b`, 'i');
/** An expected result about a place in a list: "the first product is …", but not "a first name". */
const PLACE = /\bthe (first|last) (?!name\b)\w+/i;
const CHECKS_PLACE = /\.(?:first|last|nth)\(|toHaveText\(\s*\[/;
const TICKS = /\b(?:un)?tick(?:ed|s)?\b/i;
const USES_BOX = /\.(?:un)?check\(|'checkbox'/;
/** Every box on the page, or a box inside a text, which holds none. */
const WRONG_BOX = /page\.getByRole\('checkbox'\)\.|getByText\([^)\n]*\)\.getByRole\('checkbox'/;
/** A statement that acts: neither a check nor only a wait. */
const does = (code: string): boolean =>
  code.split('\n').some((l) => /\bawait\b/.test(l) && !/\bexpect\b|\.waitFor/.test(l));

const HTTP_CALL = /\b(?:GET|POST|PUT|PATCH|DELETE) +\//;
/** " and " between two facts, not inside a text in quotes. */
const AND = / and (?=(?:[^"]*"[^"]*")*[^"]*$)/;
/** Whether the case calls an API ("Send GET /ping") instead of using a page. */
export const isApiCase = (tc: TestCase): boolean => tc.steps.some((s) => HTTP_CALL.test(s.action));

/**
 * What each step must check, by its number. An API step's "The status is 200 and the firstname is the
 * one sent" is two facts: asked for one check, a model wrote the status and left out the name.
 */
export function expectedByStep(tc: TestCase): Map<number, string[]> {
  const api = isApiCase(tc);
  const { steps } = testCaseScenario(tc);
  return new Map(
    tc.steps.map((s, i) => {
      const { expected } = steps[i]!;
      return [s.n, api ? expected.flatMap((e) => e.split(AND)) : expected];
    }),
  );
}

/** Exact values an expected result names: a price ("$29.99") or a text in quotes. */
const VALUES = /\$\d+(?:\.\d+)?|"([^"]+)"/g;
/** What something says, shows or is called, without quotes: "the counter says 2 items left". */
const SAID = [
  /\b(?:says|reads) ([^"].*)$/,
  /\bshows (\d+)\b/,
  /\bthe title ([A-Z].*)$/,
  /\blists ([A-Z][^"]*)$/,
];
/** "Both todos", "six products": words about the list, not the name of something in it. */
const NOT_A_NAME = /^(?:both|all|every|each|no|none|the|an?|one|two|three|four|five|six)\b/i;

/** The names in "Buy milk and Walk the dog are listed"; names in quotes are among the values above. */
function listedNames(expected: string): string[] {
  const end = Math.max(expected.indexOf(' is listed'), expected.indexOf(' are listed'));
  if (end < 0 || expected.includes('"')) return [];
  return expected
    .slice(0, end)
    .replace(/^only /i, '')
    .split(' and ')
    .filter((n) => /^[A-Z]/.test(n) && !NOT_A_NAME.test(n));
}

function namedValues(expected: string): string[] {
  const values = [...expected.matchAll(VALUES)].map((m) => m[1] ?? m[0]);
  const said = SAID.flatMap((pattern) => pattern.exec(expected)?.[1] ?? []);
  return [...values, ...said, ...listedNames(expected)];
}

/** Texts to look for as they stand on the page: a named value with letters, a price with its label. */
function exactTexts(expected: string): string[] {
  // "The overview shows Item total: $29.99 and Tax: $2.40": each price with the words before its colon.
  const labelled = expected
    .split(/ and |\bshows /)
    .map((part) => part.trim())
    .filter((part) => /^[A-Z][^$:]*: \$\d+(?:\.\d+)?$/.test(part));
  const named = namedValues(expected).filter((v) => /[a-z]/i.test(v));
  return [...new Set([...labelled, ...named])];
}

function quote(text: string): string {
  const escaped = text.replaceAll('\\', String.raw`\\`).replaceAll("'", String.raw`\'`);
  return `'${escaped}'`;
}

/** All the words of a step. */
export const aboutStep = (step: TestStep, expected: readonly string[]): string =>
  [step.action, step.data ?? '', ...expected].join('\n');

/** The texts the code compares the page with (toHaveText, toContainText) that the step does not have. */
const inventedTexts = (code: string, about: string): string[] =>
  code
    .split('\n')
    .flatMap((l) => l.split(/\.to(?:Have|Contain)Text\(/).slice(1))
    // An escaped character is two characters of code; matched first, it cannot also end the text.
    .flatMap((args) => [...args.matchAll(/'((?:\\.|[^'\\])*)'/g)])
    .map((m) => m[1]!.replace(/\\(.)/g, '$1'))
    .filter((text) => !about.toLowerCase().includes(text.toLowerCase()));

/**
 * The check for an expected result, corrected when the test case gives its text word for word ("the
 * page opens with the title Products") and the answer misses it, checks another text or uses a member
 * that does not exist: such a check needs no model. One about a place in a list, or about something
 * that must be gone, does, so it goes back with the problem.
 */
export function checkOf(expected: string, written: string, about: string, members: string): string {
  const plain = written.replace(/\\(['"])/g, '$1');
  // The heading "Products" is not the browser tab's title, which toHaveTitle reads.
  const tab = /\.toHaveTitle\(/.test(written) && !/\b(?:tab|browser|window)\b/i.test(expected);
  const wrong = tab || inventedTexts(written, about).length > 0 || usesUnknownMember(written, members);
  if (!wrong && namedValues(expected).every((v) => plain.includes(v))) return written;
  const texts = exactTexts(expected);
  if (!texts.length || PLACE.test(expected) || /\b(?:not|no|gone|hidden|removed|empty)\b/i.test(expected))
    return written;
  const named = texts.map((t) => `await expect(page.getByText(${quote(t)}, { exact: true })).toBeVisible();`);
  // A count of one row says "only Walk the dog" as much as its name does, so a sound check stays.
  return [...(wrong ? [] : [written]), ...named].join('\n');
}

/**
 * Whether a step checks what it expects: every exact value in its expected results is in its code, and
 * it compares the page with no text of its own. On 28 Dec a step that expected a form was "checked" by
 * the error of the next step, passed its run and was offered for approval.
 */
function valueProblems(n: number, about: string, expected: readonly string[], code: string): string[] {
  const plain = code.replace(/\\(['"])/g, '$1');
  const missing = expected.flatMap((e) =>
    namedValues(e)
      .filter((value) => !plain.includes(value))
      .map(
        (value) =>
          `Step ${n} expects "${e}" but its checkCode does not check it: await expect(<what shows it>).toContainText(${quote(value)});`,
      ),
  );
  const invented = inventedTexts(code, about).map(
    (text) =>
      `Step ${n} checks the text '${text}', which it does not expect. Check only this: ${expected.join('; ') || 'nothing'}.`,
  );
  return [...new Set([...missing, ...invented])];
}

/** The field an API fact is about: "the firstname is the one sent", "the answer has a bookingid". */
const FIELD = /\bhas an? (\w+)$|^the (?!status\b|answer\b|response\b)(\w+) is\b/i;

/** An API fact about a field whose check does not read the field, or only asks whether it is there. */
function fieldProblems(n: number, expected: readonly string[], code: string): string[] {
  const checks = code.split('\n').filter((l) => l.includes('expect('));
  return expected.flatMap((e) => {
    const found = FIELD.exec(e.trim());
    const field = found?.[1] ?? found?.[2];
    if (!field) return [];
    const check = checks.find((l) => l.toLowerCase().includes(field.toLowerCase()));
    if (!check) return [`Step ${n} expects "${e}": check the ${field} of the answer, expect(body.${field}).`];
    // "is" asks for a value; toBeDefined() passes with any.
    if (found?.[2] && /\.toBe(?:Defined|Truthy)\(/.test(check))
      return [`Step ${n} expects "${e}": compare it, expect(body.${field}).toBe(<the value>).`];
    return [];
  });
}

/** `change it to "Buy oat milk"`: the text that replaces what an editor opened by a double-click holds. */
const CHANGE_TO = /\bchange\b.*? to "([^"]+)"/i;

/**
 * A step that changes a text by double-clicking it, made to replace the text. The editor opens with the
 * old text in it, so typing " oat milk" gives "Buy milk oat milk", and the row itself cannot be filled.
 */
export function retypeWhole(step: TestStep, code: string): string {
  const text = CHANGE_TO.exec(step.action)?.[1];
  const lines = code.split('\n');
  const opened = lines.findIndex((l) => l.includes('.dblclick('));
  if (!text || opened < 0) return code;
  const editor = lines[opened]!.trim().split('.dblclick(')[0]!;
  const typed = lines.findIndex(
    (l, i) => i > opened && (l.includes('page.keyboard.type(') || l.trim().startsWith(`${editor}.fill(`)),
  );
  // Filling a text box the model found itself already replaces what it holds.
  if (typed < 0 || lines.slice(opened, typed).some((l) => l.includes('ControlOrMeta+'))) return code;
  lines.splice(
    typed,
    1,
    "await page.keyboard.press('ControlOrMeta+a');",
    `await page.keyboard.type(${quote(text)});`,
  );
  return lines.join('\n');
}

const squeeze = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The control a step says to click: `Click "Add to cart"`, "Open the cart and click Checkout". */
function controlOf(step: TestStep): string | undefined {
  const found = /\bclick (?:the )?(?:"([^"]+)"|([A-Z]\w*))/.exec(step.action.replace(/^Click\b/, 'click'));
  return found?.[1] ?? found?.[2];
}

/** What the code clicks, one text for each click, without the fixture: "Checkout" is also in `checkoutPage`. */
function clicksIn(code: string, clicks: SiteApi['clicks']): string[] {
  return code.split('\n').flatMap((line) => {
    const call = /^await ([\w.]+)\(/.exec(line.trim())?.[1] ?? '';
    const own = clicks[call];
    const direct = /\.click\(/.test(line) ? [line.trim().replace(/^await \w+\./, '')] : [];
    return [...direct, ...(own ? [own.replace(/^\w+\./, '')] : [])];
  });
}

/** The control whose click belongs to a step. "Check out" names no button, but clicking Checkout begins it. */
const ownControl = (step: TestStep): string | undefined =>
  controlOf(step) ?? (/^check out\b/i.test(step.action) ? 'Checkout' : undefined);

/** Whether the code clicks the control of a step that is not the code's own, by the code's own words. */
function clicksControlOf(step: TestStep, words: string, code: string, clicks: SiteApi['clicks']): boolean {
  const control = squeeze(ownControl(step) ?? '');
  if (!control || squeeze(words).includes(control)) return false;
  return clicksIn(code, clicks).some((c) => squeeze(c).includes(control));
}

/**
 * Moves a click made too early, and what follows it, to the later step that names it. "Leave the
 * fields empty" clicked Login, and "Click Login" only waited: told so three times, a 7B model gave the
 * same answer. A line the later step has already is dropped instead. `actions` holds each step's
 * statements by number, 0 for the setup; the order in which the page is used stays the same.
 */
export function moveEarlyClicks(
  tc: TestCase,
  actions: ReadonlyMap<number, string>,
  clicks: SiteApi['clicks'],
): Map<number, string> {
  const lines = new Map([...actions].map(([n, code]) => [n, code.split('\n').filter((l) => l.trim())]));
  const wordsOf = (n: number) => tc.steps.find((s) => s.n === n)?.action ?? tc.preconditions.join(' ');
  for (const n of [0, ...tc.steps.map((s) => s.n)]) {
    const kept: string[] = [];
    const moved = new Map<number, string[]>();
    let owner = n;
    for (const line of lines.get(n) ?? []) {
      owner = tc.steps.find((s) => s.n > owner && clicksControlOf(s, wordsOf(n), line, clicks))?.n ?? owner;
      if (owner === n) kept.push(line);
      else if (!lines.get(owner)?.includes(line)) moved.set(owner, [...(moved.get(owner) ?? []), line]);
    }
    lines.set(n, kept);
    for (const [to, early] of moved) lines.set(to, [...early, ...(lines.get(to) ?? [])]);
  }
  return new Map([...lines].map(([n, code]) => [n, code.join('\n')]));
}

/**
 * Whether the code clicks what another step says to click. Such a spec can pass its run and still
 * test the wrong thing: the setup clicked Checkout, step 1 clicked Continue, and step 1's own check
 * of the form held all the same (29 Dec 2026).
 */
function strayClicks(
  tc: TestCase,
  where: { n: number; name: string; words: string },
  code: string,
  clicks: SiteApi['clicks'],
): string[] {
  return tc.steps
    .filter((s) => s.n !== where.n && clicksControlOf(s, where.words, code, clicks))
    .map(
      (s) => `${where.name} clicks ${ownControl(s)}, which is the work of step ${s.n}: leave that out of it.`,
    );
}

/** What is wrong with the way a step does its action. */
function actionProblems(step: TestStep, code: string, clicks: SiteApi['clicks']): string[] {
  const problems: string[] = [];
  // A step that checks without acting would test the page as the step before left it.
  if (ACTS.test(step.action) && !does(code))
    problems.push(`Step ${step.n} does not do its action: write the statement for "${step.action}" first.`);
  // Going to the next page's address passes with the button to it broken.
  if (/\bclick\b/i.test(step.action) && code.includes('.goto('))
    problems.push(`Step ${step.n} says to click: get to the page by clicking, without goto().`);
  // `Click "Mark all as complete"` is not done by ticking each box, though the page then looks the same.
  const control = controlOf(step);
  // A method may do the click under another name, as fillCustomer() does with Continue.
  const calls = code.split('\n').map((l) => l.trim().replace(/^await \w+\./, ''));
  if (
    control &&
    does(code) &&
    ![...calls, ...clicksIn(code, clicks)].some((c) => squeeze(c).includes(squeeze(control)))
  )
    problems.push(`Step ${step.n} must click "${control}" itself: find it by that name.`);
  return problems;
}

/** What is wrong with the way a step checks its expected results. */
function checkProblems(step: TestStep, expected: readonly string[], code: string): string[] {
  const problems = valueProblems(step.n, aboutStep(step, expected), expected, code);
  // On 28 Dec a "cheapest first" spec found the product by its name: it passes with the sorting broken.
  const place = expected.find((e) => PLACE.test(e));
  if (place && !CHECKS_PLACE.test(code))
    problems.push(
      `Step ${step.n} expects "${place}": check the place in the list, with list.first() or list.last(), not a row found by its name.`,
    );
  return problems;
}

/** What is wrong with a piece of code whatever its step expects. `where` is "Step 2" or "The setup". */
function codeProblems(where: string, words: string, code: string): string[] {
  const problems: string[] = [];
  // Clicking a row's text leaves its box as it was, and the next check then looks like a product bug.
  if (TICKS.test(words) && (!USES_BOX.test(code) || WRONG_BOX.test(code)))
    problems.push(
      `${where} must tick a box: the box of its own row, list.filter({ hasText: '…' }).getByRole('checkbox').check().`,
    );
  const lines = code.split('\n').map((l) => l.trimStart());
  if (lines.some((l) => /^(?:import|export|class)\b/.test(l)) || /\btest(?:\.\w+)?\(/.test(code))
    problems.push(
      `${where} has an import, a class or a test in it: write only the statements that go inside.`,
    );
  return problems;
}

/** Why an answer cannot become a spec, one line each, worded for the model's next attempt. */
export function answerProblems(
  tc: TestCase,
  bodies: ReadonlyMap<number, string>,
  setup: string,
  clicks: SiteApi['clicks'],
): string[] {
  const expectedOf = expectedByStep(tc);
  return [
    ...codeProblems('The setup', tc.preconditions.join(' '), setup),
    ...strayClicks(tc, { n: 0, name: 'The setup', words: tc.preconditions.join(' ') }, setup, clicks),
    ...tc.steps.flatMap((step) => {
      const code = bodies.get(step.n) ?? '';
      return [
        ...actionProblems(step, code, clicks),
        ...strayClicks(tc, { n: step.n, name: `Step ${step.n}`, words: step.action }, code, clicks),
        ...codeProblems(`Step ${step.n}`, step.action, code),
        ...checkProblems(step, expectedOf.get(step.n)!, code),
        ...(isApiCase(tc) ? fieldProblems(step.n, expectedOf.get(step.n)!, code) : []),
      ];
    }),
  ];
}
