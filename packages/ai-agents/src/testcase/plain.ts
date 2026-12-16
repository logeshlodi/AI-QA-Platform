// Reads a test case written as plain manual steps, the way a tester types it in a ticket or a
// document: an optional title, preconditions, numbered steps with what to expect, and expected
// results. Headings are matched loosely (with or without # or bold, any case) because nobody writes
// them the same way twice. Rules only; no model is asked.
import { CHECK_VERB, clip, firstUrl, splitExpected, type TestCaseDraft, type TestStep } from './schema';

type Section = 'title' | 'id' | 'preconditions' | 'steps' | 'expected' | 'data' | 'tags' | 'url' | 'other';

const HEADINGS: [RegExp, Section][] = [
  [/^(?:test\s*case|title|name|summary|scenario)$/i, 'title'],
  [/^(?:id|test\s*id|case\s*id|key)$/i, 'id'],
  [/^(?:pre-?\s*conditions?|prerequisites?|setup|given)$/i, 'preconditions'],
  [/^(?:steps?|test\s*steps?|procedure|steps\s*to\s*(?:follow|reproduce))$/i, 'steps'],
  [/^(?:expected(?:\s*results?|\s*outcomes?|\s*behaviou?r)?|outcomes?)$/i, 'expected'],
  [/^(?:test\s*)?data$/i, 'data'],
  [/^(?:tags?|labels?)$/i, 'tags'],
  [/^(?:url|page|target|environment|application)$/i, 'url'],
  [/^(?:description|notes?|objective|purpose|priority|type|author)$/i, 'other'],
];

/** "## Steps", "**Expected result:** text" or "Preconditions - text": the heading and any text after it. */
function heading(line: string): { section: Section; rest: string } | undefined {
  const m =
    /^\s*(?:#{1,6}\s*)?(?:\*\*|__)?([A-Za-z][A-Za-z -]{0,40}?)(?:\*\*|__)?\s*(?::|\s-\s|$)(?:\*\*|__)?\s*(.*)$/.exec(
      line,
    );
  if (!m) return undefined;
  const name = m[1]!.trim();
  const found = HEADINGS.find(([re]) => re.test(name));
  if (!found) return undefined;
  // A bare word like "Given" or "Setup" on its own counts as a heading only with a colon or #.
  if (!/[:#]/.test(line) && !/\s-\s/.test(line) && m[2]) return undefined;
  return { section: found[1], rest: m[2]!.trim() };
}

const NUMBERED = /^\s*(?:step\s*)?(\d{1,3})\s*[.):-]\s*(.+)$/i;
const BULLET = /^\s*[-*+•]\s+(.+)$/;

function item(line: string): { n?: number; text: string } | undefined {
  const num = NUMBERED.exec(line);
  if (num) return { n: Number(num[1]), text: num[2]!.trim() };
  const bullet = BULLET.exec(line);
  if (bullet) return { text: bullet[1]!.trim() };
  return undefined;
}

/** Reads one plain test case. `source` is the file name or "paste". */
export function readPlain(text: string, source: string): TestCaseDraft {
  const lines = text.split('\n');
  let section: Section | undefined;
  let title: string | undefined;
  let id: string | undefined;
  const preconditions: string[] = [];
  const steps: TestStep[] = [];
  const expectedItems: { n?: number; text: string }[] = [];
  const data: string[] = [];
  const tags: string[] = [];
  const notes: string[] = [];
  let url: string | undefined;
  let firstLine: string | undefined;

  const addStep = (raw: string) => {
    const check = CHECK_VERB.exec(raw);
    const { action, expected } = splitExpected(raw);
    steps.push({
      n: steps.length + 1,
      action: clip(action, 500),
      expected: expected ? [clip(expected, 500)] : check ? [clip(check[1]!, 500)] : [],
    });
  };

  for (const raw of lines) {
    const line = raw.replace(/\t/g, '  ');
    if (!line.trim()) continue;
    url ??= firstUrl(line);
    const last = steps.at(-1);
    // "Expected: ..." or "Data: ..." with text, under a step, belongs to that step, not a new section.
    if (last && (section === 'steps' || section === undefined)) {
      const exp = /^\s*(?:[-*+]\s*)?expected(?: results?)?\s*:\s*(\S.*)$/i.exec(line);
      const dat = /^\s*(?:[-*+]\s*)?(?:test\s*)?data\s*:\s*(\S.*)$/i.exec(line);
      if (exp) {
        last.expected.push(clip(exp[1]!, 500));
        continue;
      }
      if (dat) {
        last.data = clip(last.data ? `${last.data}; ${dat[1]}` : dat[1]!, 500);
        continue;
      }
    }
    const h = heading(line);
    if (h) {
      section = h.section;
      if (!h.rest) continue;
      // Text on the heading's own line belongs to it, as a one-line section.
      if (section === 'title') title = h.rest;
      else if (section === 'id') id = h.rest.split(/\s/)[0];
      else if (section === 'tags') tags.push(...h.rest.split(/[\s,]+/).filter(Boolean));
      else if (section === 'preconditions') preconditions.push(h.rest);
      else if (section === 'expected') expectedItems.push({ text: h.rest });
      else if (section === 'data') data.push(h.rest);
      else if (section === 'steps') addStep(h.rest);
      // "Title: x", "ID: x", "Tags: x" and "Page: x" end on their own line: what follows is not theirs.
      if (['title', 'id', 'tags', 'url'].includes(section)) section = undefined;
      continue;
    }
    const it = item(line);
    const indented = /^\s{2,}\S/.test(raw) && !it;
    // An indented line under a step that is not an item of its own carries that step on.
    if (last && indented && (section === 'steps' || section === undefined)) {
      last.action = clip(`${last.action} ${line.trim()}`, 500);
      continue;
    }
    const textOf = it?.text ?? line.trim();
    switch (section) {
      case 'steps':
        addStep(textOf);
        break;
      case 'preconditions':
        preconditions.push(textOf);
        break;
      case 'expected':
        expectedItems.push({ n: it?.n, text: textOf });
        break;
      case 'data':
        data.push(textOf);
        break;
      case 'tags':
        tags.push(...textOf.split(/[\s,]+/).filter(Boolean));
        break;
      case 'title':
        title ??= textOf;
        break;
      case 'id':
        id ??= textOf.split(/\s/)[0];
        break;
      case 'url':
      case 'other':
        break;
      case undefined:
        // No heading yet: numbered lines are steps, the first other line is the title.
        if (it?.n !== undefined) addStep(it.text);
        else firstLine ??= textOf;
        break;
    }
  }

  // "Expected results" numbered like the steps pair with them; anything else is for the whole case.
  const expected: string[] = [];
  const numbered = expectedItems.filter((e) => e.n !== undefined);
  const pairs = numbered.length > 0 && numbered.every((e) => steps.some((s) => s.n === e.n));
  for (const e of expectedItems) {
    const step = pairs && e.n !== undefined ? steps.find((s) => s.n === e.n) : undefined;
    if (step) step.expected.push(clip(e.text, 500));
    else expected.push(clip(e.text, 500));
  }
  if (data.length && steps.length) {
    // Test data listed apart from the steps goes to the first step that does something with it.
    const first =
      steps.find((s) => /\b(enter|type|fill|input|select|choose|sign|log)/i.test(s.action)) ?? steps[0]!;
    first.data = clip([first.data, ...data].filter(Boolean).join('; '), 500);
  }
  if (!title && firstLine) title = firstLine;
  if (!title) {
    title = steps[0]?.action ?? 'Untitled test case';
    notes.push('No title was given, so the first step names the test case.');
  }
  return {
    ...(id ? { id } : {}),
    title: clip(title.replace(/^#+\s*/, ''), 200),
    format: 'plain',
    source,
    ...(url ? { url } : {}),
    preconditions: preconditions.map((p) => clip(p, 500)).slice(0, 20),
    steps: steps.slice(0, 50),
    expected: expected.slice(0, 20),
    tags,
    notes,
  };
}
