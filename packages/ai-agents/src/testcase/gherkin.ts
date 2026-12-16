// Reads Gherkin test cases: each Scenario becomes one test case, and each row of a Scenario
// Outline's Examples becomes one more. Given steps before the first When are preconditions, When
// steps are the steps, and Then steps are what to expect after the When before them. A few dozen lines
// cover the Gherkin testers paste (Feature, Background, Scenario, Scenario Outline, Examples, tags,
// tables and doc strings), so the plan's @cucumber/gherkin is not added for it.
import { clip, firstUrl, type TestCaseDraft, type TestStep } from './schema';

interface RawStep {
  keyword: 'given' | 'when' | 'then' | 'and' | 'but' | '*';
  text: string;
  extra: string[];
}

interface RawScenario {
  title: string;
  tags: string[];
  steps: RawStep[];
  examples: { header: string[]; rows: string[][] }[];
}

const STEP = /^(given|when|then|and|but|\*)\s+(.+)$/i;
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

/** Reads every scenario in a feature file. `source` is the file name or "paste". */
export function readGherkin(text: string, source: string): TestCaseDraft[] {
  const lines = text.split('\n');
  let feature = '';
  const background: RawStep[] = [];
  const scenarios: RawScenario[] = [];
  let pendingTags: string[] = [];
  let featureTags: string[] = [];
  let into: 'background' | 'scenario' | 'examples' | undefined;
  let docString = false;
  let current: RawScenario | undefined;
  const steps = () => (into === 'background' ? background : (current?.steps ?? []));

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('"""') || line.startsWith('```')) {
      docString = !docString;
      continue;
    }
    if (docString) {
      steps().at(-1)?.extra.push(line);
      continue;
    }
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('@')) {
      pendingTags.push(...line.split(/\s+/).filter((t) => t.startsWith('@')));
      continue;
    }
    const feat = /^feature:\s*(.*)$/i.exec(line);
    if (feat) {
      feature = feat[1]!.trim();
      featureTags = pendingTags;
      pendingTags = [];
      continue;
    }
    if (/^background:/i.test(line)) {
      into = 'background';
      continue;
    }
    const scen = /^(?:scenario(?: outline| template)?|example):\s*(.*)$/i.exec(line);
    if (scen) {
      current = { title: scen[1]!.trim(), tags: [...featureTags, ...pendingTags], steps: [], examples: [] };
      pendingTags = [];
      scenarios.push(current);
      into = 'scenario';
      continue;
    }
    if (/^(?:examples|scenarios):/i.test(line)) {
      current?.examples.push({ header: [], rows: [] });
      into = 'examples';
      continue;
    }
    if (line.startsWith('|')) {
      if (into === 'examples' && current) {
        const table = current.examples.at(-1)!;
        if (table.header.length === 0) table.header = cells(line);
        else table.rows.push(cells(line));
      } else steps().at(-1)?.extra.push(cells(line).join(', '));
      continue;
    }
    const step = STEP.exec(line);
    if (step && into !== 'examples') {
      steps().push({
        keyword: step[1]!.toLowerCase() as RawStep['keyword'],
        text: step[2]!.trim(),
        extra: [],
      });
    }
    // Anything else (a description under Feature or Scenario) is prose, not part of the test.
  }

  const drafts: TestCaseDraft[] = [];
  for (const s of scenarios) {
    const rows = s.examples.flatMap((t) => t.rows.map((r) => ({ header: t.header, row: r })));
    if (rows.length === 0) drafts.push(toDraft(s, background, feature, source, {}));
    rows.forEach(({ header, row }, i) => {
      const values = Object.fromEntries(header.map((h, j) => [h, row[j] ?? '']));
      drafts.push(toDraft(s, background, feature, source, values, i + 1));
    });
  }
  return drafts;
}

function fill(text: string, values: Record<string, string>): string {
  return text.replace(/<([^<>]{1,40})>/g, (whole, name: string) => values[name] ?? whole);
}

function toDraft(
  s: RawScenario,
  background: RawStep[],
  feature: string,
  source: string,
  values: Record<string, string>,
  row?: number,
): TestCaseDraft {
  const preconditions: string[] = [];
  const steps: TestStep[] = [];
  const expected: string[] = [];
  const notes: string[] = [];
  let phase: 'given' | 'when' | 'then' = 'given';
  for (const st of [...background, ...s.steps]) {
    const text = clip(fill(st.text, values), 500);
    const extra = st.extra.length ? clip(fill(st.extra.join('; '), values), 500) : undefined;
    if (st.keyword === 'given') phase = 'given';
    else if (st.keyword === 'when') phase = 'when';
    else if (st.keyword === 'then') phase = 'then';
    // "And" and "But" carry on the step before them; "*" too.
    if (phase === 'given' && steps.length === 0) {
      preconditions.push(extra ? clip(`${text} (${extra})`, 500) : text);
    } else if (phase === 'then') {
      const last = steps.at(-1);
      if (last) last.expected.push(extra ? clip(`${text}: ${extra}`, 500) : text);
      else expected.push(text);
    } else {
      // A Given after a When is a step too: the test still has to do it, in that order.
      steps.push({ n: steps.length + 1, action: text, ...(extra ? { data: extra } : {}), expected: [] });
    }
  }
  if (steps.length === 0 && preconditions.length > 0) {
    // A scenario with only Given and Then: the last Given is what the test does.
    const action = preconditions.pop()!;
    steps.push({ n: 1, action, expected: [...expected] });
    expected.length = 0;
  }
  const base = s.title || feature || 'Untitled scenario';
  const title = row ? `${fill(base, values)} (example ${row})` : base;
  const url = firstUrl([feature, s.title, ...s.steps.map((x) => x.text)].join('\n'));
  if (Object.values(values).some((v) => v === '')) notes.push('An Examples row has an empty cell.');
  return {
    title: clip(title, 200),
    format: 'gherkin',
    source,
    ...(url ? { url } : {}),
    preconditions,
    steps,
    expected,
    tags: [...new Set(s.tags)],
    notes,
  };
}
