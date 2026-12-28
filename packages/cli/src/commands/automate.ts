// `aiqa automate`: test case to automation (Phase 11, Sprint A4). It reads a test case file (manual
// steps, Gherkin, CSV, Excel, a TestRail or Xray export), shows each case back as it was understood
// and keeps it under .aiqa/automate/<id>/, so the person confirms the reading before anything is
// generated from it. With --generate it maps the case onto the repository and writes a spec there
// too, never into the test folders: a person approves that step later (ADR 0014). bin.ts wires the
// command and the browser; the parts here run without one.
import fs from 'node:fs';
import path from 'node:path';
import {
  type AssertionMap,
  assertionMap,
  classApi,
  classMembers,
  dataTypes,
  endingClicks,
  expectedCount,
  fixtureClasses,
  formatAssertionMap,
  formatMapping,
  knownLocators,
  mapTestCase,
  type PageObjectRef,
  type ReadFormat,
  readTestCaseRows,
  readTestCases,
  renderTestCase,
  type SiteApi,
  type SourceDoc,
  stepTitle,
  type TargetRef,
  type TestCase,
  type TestCaseMapping,
  testIdAttributeOf,
} from '@aiqa/ai-agents';

/** The formats `--format` takes. */
export const AUTOMATE_FORMATS: readonly ReadFormat[] = [
  'auto',
  'plain',
  'gherkin',
  'csv',
  'testrail',
  'xray',
];

/** A workbook's sheets as rows keyed by their header, as @aiqa/doc-compare's readWorkbook returns them. */
export type WorkbookReader = (
  bytes: Uint8Array,
) => Promise<{ name: string; rows: Record<string, unknown>[] }[]>;

/** The real reader, loaded only for an Excel file: doc-compare already reads workbooks with exceljs. */
const docCompareWorkbook: WorkbookReader = async (bytes) => {
  const { readWorkbook, cellText } = await import('@aiqa/doc-compare');
  const sheets = await readWorkbook(bytes);
  return sheets.map((s) => ({
    name: s.name,
    rows: s.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cellText(v)]))),
  }));
};

const cell = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return typeof v === 'string' ? v : JSON.stringify(v);
};

/**
 * Reads every test case in a file. An Excel workbook is read sheet by sheet, and a sheet with no step
 * or expected-result column is passed over; every other file is read as text.
 */
export async function readTestCaseFile(
  file: string,
  options: { format?: ReadFormat; readWorkbook?: WorkbookReader } = {},
): Promise<TestCase[]> {
  const source = path.basename(file);
  if (/\.xls[xm]$/i.test(file)) {
    const sheets = await (options.readWorkbook ?? docCompareWorkbook)(fs.readFileSync(file));
    const cases: TestCase[] = [];
    const skipped: string[] = [];
    for (const sheet of sheets) {
      if (sheet.rows.length === 0) continue;
      const rows = sheet.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cell(v)])));
      try {
        cases.push(...readTestCaseRows(rows, `${source} (${sheet.name})`));
      } catch (error) {
        // A workbook often has a cover or a lookup sheet; it is named, not a reason to stop.
        skipped.push(`${sheet.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (cases.length === 0)
      throw new Error(`No test cases were found in ${source}.\n${skipped.map((s) => `  ${s}`).join('\n')}`);
    return cases;
  }
  if (/\.xls$/i.test(file))
    throw new Error(`${source} is an old .xls workbook: save it as .xlsx or CSV first.`);
  return readTestCases(fs.readFileSync(file, 'utf8'), { source, format: options.format });
}

/** Keeps each case as testcase.json and testcase.md under dir/<id>/. Returns the folders written. */
export function saveTestCases(cases: readonly TestCase[], dir: string): string[] {
  return cases.map((tc) => {
    const folder = path.join(dir, tc.id);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'testcase.json'), `${JSON.stringify(tc, null, 2)}\n`);
    fs.writeFileSync(path.join(folder, 'testcase.md'), renderTestCase(tc));
    return folder;
  });
}

/** What a person reads after `aiqa automate <file>`: each case shown back, then where it was kept. */
export function formatShowBack(cases: readonly TestCase[], folders: readonly string[], root: string): string {
  const parts = cases.map((tc, i) => {
    const kept = folders[i] ? `\nKept in ${path.relative(root, folders[i]) || '.'}.` : '';
    const count = expectedCount(tc);
    const checks = `${tc.steps.length} step(s) and ${count} expected result(s), each to become at least one assertion.`;
    return `${renderTestCase(tc)}\n${checks}${kept}`;
  });
  const header = `Read ${cases.length} test case(s). Check each one below before anything is generated from it.`;
  return [header, ...parts].join('\n\n---\n\n');
}

/** Every file under `dir` whose name ends with `suffix`, as paths relative to `root`, sorted. */
function filesUnder(root: string, dir: string, suffix: string): string[] {
  const start = path.join(root, dir);
  if (!fs.existsSync(start)) return [];
  return (fs.readdirSync(start, { recursive: true, withFileTypes: true }) as fs.Dirent[])
    .filter((e) => e.isFile() && e.name.endsWith(suffix))
    .map((e) => path.relative(root, path.join(e.parentPath, e.name)).replaceAll('\\', '/'))
    .sort((a, b) => a.localeCompare(b));
}

/**
 * What the Playwright framework already has for a test case: the page objects and flows behind its
 * fixtures (each with its site folder) and its specs, generated ones left out so the agent learns from
 * reviewed code only.
 */
export function frameworkKnowledge(framework: string): {
  pageObjects: (PageObjectRef & { site?: string; file: string })[];
  specs: SourceDoc[];
} {
  const fixturesFile = path.join(framework, 'src', 'fixtures', 'index.ts');
  const pageObjects = fixtureClasses(fs.readFileSync(fixturesFile, 'utf8')).flatMap((f) => {
    const file = path.join(path.dirname(fixturesFile), `${f.importPath}.ts`);
    if (!fs.existsSync(file)) return [];
    const site = /\/pages\/([\w-]+)\//.exec(f.importPath)?.[1];
    return [
      {
        ...f,
        members: classMembers(fs.readFileSync(file, 'utf8')),
        ...(site ? { site } : {}),
        file: path.relative(framework, file).replaceAll('\\', '/'),
      },
    ];
  });
  const specs = filesUnder(framework, 'tests', '.spec.ts')
    .filter((p) => !p.startsWith('tests/generated/'))
    .map((p) => ({ path: p, text: fs.readFileSync(path.join(framework, p), 'utf8') }));
  return { pageObjects, specs };
}

/**
 * What a spec may call on the site a test case tests: its page objects' members with the components
 * and data types they use, or, for a site without page objects, the locators its specs already use.
 */
function siteApi(
  framework: string,
  known: ReturnType<typeof frameworkKnowledge>,
  mapping: TestCaseMapping,
): SiteApi {
  const read = (file: string) => fs.readFileSync(path.join(framework, file), 'utf8');
  const pages = known.pageObjects.filter((p) => mapping.pageObjects.some((m) => m.fixture === p.fixture));
  const sources = pages.map((p) => ({ name: `${p.fixture} (fixture)`, code: read(p.file) }));
  // A page object's parts (the header with the cart badge) live in components it imports, and the
  // names its methods take (a demo user, a sort order) in types. Without them the model guesses.
  const imported = (folder: string): string[] => {
    const from = new RegExp(String.raw`from '(?:\.\./)+${folder}/([\w.-]+)'`, 'g');
    const files = sources.flatMap((s) => [...s.code.matchAll(from)].map((m) => `src/${folder}/${m[1]}.ts`));
    return [...new Set(files)].filter((f) => fs.existsSync(path.join(framework, f)));
  };
  const components = imported('components').map((f) => {
    const code = read(f);
    return classApi(/export class (\w+)/.exec(code)?.[1] ?? f, code);
  });
  const data = imported('data').map(read);
  const types = [...sources.map((s) => s.code), ...data].map(dataTypes).filter(Boolean);
  const users = data.flatMap((code) => {
    const list = code.split(/[uU]sers = \{/)[1]?.split('} as const')[0] ?? '';
    return [...list.matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[2]!, m[1]!] as const);
  });
  const target = mapping.target?.name ?? '';
  return {
    members: [...sources.map((s) => classApi(s.name, s.code)), ...components, ...types].join('\n'),
    locators: pages.length ? [] : knownLocators(known.specs, target),
    fixtures: pages.map((p) => p.fixture),
    users: Object.fromEntries(users),
    clicks: Object.assign(
      {},
      ...pages.map((p) => endingClicks(p.fixture, read(p.file))),
    ) as SiteApi['clicks'],
    testIdAttribute: testIdAttributeOf(known.specs, target),
  };
}

/** The mapping, plus what the generated spec may call on the site it chose. */
export function mapForGeneration(
  framework: string,
  tc: TestCase,
  targets: readonly TargetRef[],
): { mapping: TestCaseMapping; site: SiteApi } {
  const known = frameworkKnowledge(framework);
  const mapping = mapTestCase(tc, { targets, pageObjects: known.pageObjects, specs: known.specs });
  return { mapping, site: siteApi(framework, known, mapping) };
}

/** Where a generated spec goes while it is checked: inside the framework, removed again afterwards. */
export const automateSpecFile = (tc: TestCase): string =>
  `tests/generated/automate/${tc.id.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}.spec.ts`;

/**
 * The rules-only path (no model): a spec outline with one test.step per step and each expected
 * result written beside it, for a person to finish. It is kept under .aiqa/, never run.
 */
export function draftSpec(tc: TestCase, mapping: TestCaseMapping): string {
  const fixtures = mapping.pageObjects.map((p) => p.fixture);
  const last = tc.steps.length - 1;
  const steps = tc.steps.flatMap((s, i) => {
    const expected = i === last ? [...s.expected, ...tc.expected] : s.expected;
    return [
      `    await test.step('${stepTitle(s)}', async () => {`,
      ...(s.data ? [`      // Data: ${s.data}`] : []),
      `      // Do: ${s.action}`,
      ...expected.map((e) => `      // Check: ${e}`),
      '    });',
    ];
  });
  const title = tc.title.replace(/['\\]/g, '');
  return [
    '// A draft written without a model (AI is off): finish each step, then check it with aiqa review.',
    "import { expect, test } from '../../../src/fixtures';",
    '',
    ...(mapping.target ? [`test.use({ targetName: '${mapping.target.name}' });`, ''] : []),
    `test.describe('${title}', () => {`,
    `  test('${title}', async ({ ${fixtures.length ? fixtures.join(', ') : 'page'} }) => {`,
    ...tc.preconditions.map((p) => `    // Before: ${p}`),
    ...steps,
    '  });',
    '});',
    '',
  ].join('\n');
}

/** Keeps the mapping, and the spec with its step-to-assertion map, beside the test case. */
export function saveGeneration(
  folder: string,
  tc: TestCase,
  parts: { mapping: TestCaseMapping; code?: string; specName?: string },
): AssertionMap | undefined {
  fs.writeFileSync(path.join(folder, 'mapping.json'), `${JSON.stringify(parts.mapping, null, 2)}\n`);
  fs.writeFileSync(path.join(folder, 'mapping.md'), `${formatMapping(parts.mapping)}\n`);
  if (!parts.code) return undefined;
  fs.writeFileSync(path.join(folder, parts.specName ?? 'spec.ts'), parts.code);
  const map = assertionMap(tc, parts.code);
  fs.writeFileSync(path.join(folder, 'assertion-map.json'), `${JSON.stringify(map, null, 2)}\n`);
  fs.writeFileSync(path.join(folder, 'assertion-map.md'), `${formatAssertionMap(map)}\n`);
  return map;
}
