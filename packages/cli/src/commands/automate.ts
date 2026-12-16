// `aiqa automate`: test case to automation (Phase 11, Sprint A4). This first step reads a test case
// file (manual steps, Gherkin, CSV, Excel, a TestRail or Xray export), shows each case back as it was
// understood and keeps it under .aiqa/automate/<id>/, so the person confirms the reading before
// anything is generated from it. bin.ts wires the command; the parts here run without a browser.
import fs from 'node:fs';
import path from 'node:path';
import {
  expectedCount,
  type ReadFormat,
  readTestCaseRows,
  readTestCases,
  renderTestCase,
  type TestCase,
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
