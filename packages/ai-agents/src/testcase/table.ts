// Reads test cases from a sheet: a CSV file, an Excel sheet (the CLI turns it into the same rows), a
// TestRail CSV export or an Xray CSV import file. Each tool names its columns differently, so columns
// are found by a list of names each; a case runs over as many rows as it has steps, and a new id or
// title starts the next case. TestRail's "text" template, with every step in one cell, is split on
// the step numbers.
import { CHECK_VERB, clip, firstUrl, type TestCaseDraft, type TestCaseFormat, type TestStep } from './schema';

type Column = 'id' | 'title' | 'preconditions' | 'step' | 'data' | 'expected' | 'tags' | 'url';

const ALIASES: Record<Column, string[]> = {
  id: ['id', 'test id', 'test case id', 'case id', 'tcid', 'tc id', 'issue key', 'key', 'test key'],
  title: ['title', 'test case', 'test case name', 'test name', 'name', 'summary', 'test summary', 'scenario'],
  preconditions: ['preconditions', 'precondition', 'pre-conditions', 'prerequisites', 'setup'],
  step: [
    'steps (step)',
    'step',
    'steps',
    'action',
    'test step',
    'test steps',
    'step action',
    'step description',
  ],
  data: ['data', 'test data', 'steps (additional info)', 'step data'],
  expected: [
    'steps (expected result)',
    'expected result',
    'expected results',
    'expected',
    'expected outcome',
    'expected behaviour',
    'expected behavior',
    'result',
  ],
  tags: ['tags', 'labels', 'label', 'references'],
  url: ['url', 'page', 'page url', 'link'],
};

const norm = (h: string) => h.toLowerCase().replace(/\*/g, '').replace(/\s+/g, ' ').trim();

/** The column each role reads from, by the first header that matches one of its names. */
export function tableColumns(headers: readonly string[]): Partial<Record<Column, string>> {
  const found: Partial<Record<Column, string>> = {};
  const used = new Set<string>();
  for (const role of Object.keys(ALIASES) as Column[]) {
    for (const name of ALIASES[role]) {
      const header = headers.find((h) => norm(h) === name && !used.has(h));
      if (header) {
        found[role] = header;
        used.add(header);
        break;
      }
    }
  }
  return found;
}

/** TestRail and Xray by their own column names; any other sheet keeps the format it was read as. */
export function tableFormat(headers: readonly string[], fallback: 'csv' | 'excel'): TestCaseFormat {
  const h = headers.map(norm);
  if (h.some((x) => x.startsWith('steps (')) || h.includes('section') || h.includes('section hierarchy'))
    return 'testrail';
  if (h.includes('action') && h.some((x) => ['tcid', 'issue key', 'test summary', 'test key'].includes(x)))
    return 'xray';
  return fallback;
}

/** "1. Open the page\n2. Click Add" into its numbered lines; text with no numbers stays one item. */
export function numberedLines(cell: string): { n?: number; text: string }[] {
  const out: { n?: number; text: string }[] = [];
  for (const raw of cell.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(?:step\s*)?(\d{1,3})\s*[.):-]\s*(.+)$/i.exec(line);
    if (m) out.push({ n: Number(m[1]), text: m[2]!.trim() });
    else if (out.length) out.at(-1)!.text += ` ${line}`;
    else out.push({ text: line });
  }
  return out;
}

/** Reads every test case in a sheet's rows (header names to cell text). */
export function readTable(
  records: readonly Record<string, string>[],
  source: string,
  fallback: 'csv' | 'excel',
): TestCaseDraft[] {
  const headers = Object.keys(records[0] ?? {});
  const col = tableColumns(headers);
  if (!col.step && !col.expected)
    throw new Error(
      `${source} has no column for the steps or the expected results; its columns are ${headers.join(', ') || '(none)'}.`,
    );
  const format = tableFormat(headers, fallback);
  const cell = (r: Record<string, string>, role: Column) => (col[role] ? (r[col[role]] ?? '').trim() : '');
  const drafts: TestCaseDraft[] = [];
  let current: TestCaseDraft | undefined;

  for (const r of records) {
    const id = cell(r, 'id');
    const title = cell(r, 'title');
    const startsNew =
      !current || (id !== '' && id !== (current.id ?? '')) || (title !== '' && title !== current.title);
    if (startsNew && (id || title || !current)) {
      current = {
        ...(id ? { id } : {}),
        title: clip(title || id || `Test case ${drafts.length + 1}`, 200),
        format,
        source,
        preconditions: [],
        steps: [],
        expected: [],
        tags: [],
        notes: [],
      };
      drafts.push(current);
    }
    const c = current!;
    const pre = cell(r, 'preconditions');
    if (pre) c.preconditions.push(...numberedLines(pre).map((p) => clip(p.text, 500)));
    const tags = cell(r, 'tags');
    if (tags) c.tags.push(...tags.split(/[\s,;]+/).filter((t) => /^@?[\w.:-]{1,40}$/.test(t)));
    const url = cell(r, 'url') || firstUrl(Object.values(r).join(' '));
    if (url && !c.url) {
      const parsed = firstUrl(url);
      if (parsed) c.url = parsed;
    }
    addSteps(c, cell(r, 'step'), cell(r, 'data'), cell(r, 'expected'));
  }
  for (const d of drafts) {
    d.preconditions = [...new Set(d.preconditions)].slice(0, 20);
    d.tags = [...new Set(d.tags)].slice(0, 20);
  }
  return drafts;
}

function addSteps(c: TestCaseDraft, stepCell: string, dataCell: string, expectedCell: string): void {
  if (!stepCell && !expectedCell) return;
  const actions = numberedLines(stepCell);
  const results = numberedLines(expectedCell);
  // TestRail's text template: several numbered steps in one cell, results numbered to match.
  if (actions.length > 1) {
    for (const a of actions) {
      const n = c.steps.length + 1;
      const match = a.n !== undefined ? results.filter((e) => e.n === a.n) : [];
      c.steps.push(
        step(
          n,
          a.text,
          undefined,
          match.map((m) => m.text),
        ),
      );
    }
    const unpaired = results.filter((e) => e.n === undefined || !actions.some((a) => a.n === e.n));
    c.expected.push(...unpaired.map((e) => clip(e.text, 500)));
    return;
  }
  const action = actions[0]?.text ?? '';
  const expected = expectedCell ? [expectedCell] : [];
  if (!action) {
    // A row with only an expected result: it belongs to the step before it, or to the whole case.
    const last = c.steps.at(-1);
    if (last) last.expected.push(...expected.map((e) => clip(e, 500)));
    else c.expected.push(...expected.map((e) => clip(e, 500)));
    return;
  }
  c.steps.push(step(c.steps.length + 1, action, dataCell || undefined, expected));
}

function step(n: number, action: string, data: string | undefined, expected: string[]): TestStep {
  const check = expected.length === 0 ? CHECK_VERB.exec(action) : null;
  return {
    n,
    action: clip(action, 500),
    ...(data ? { data: clip(data, 500) } : {}),
    expected: (check ? [check[1]!] : expected).map((e) => clip(e, 500)).slice(0, 10),
  };
}
