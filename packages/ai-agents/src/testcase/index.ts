// Test case reader (Phase 11, Sprint A4): the first step of "test case to automation". A pasted or
// uploaded test case, in whichever format the tester has it, becomes one checked TestCase per case,
// and renderTestCase shows it back so the person can confirm it was read right before anything is
// generated from it. Rules only, so it works with AI switched off (ADR 0004).
import { parseCsv } from '@aiqa/test-data-engine';
import { readGherkin } from './gherkin';
import { readPlain } from './plain';
import {
  idFromTitle,
  MAX_TESTCASE_INPUT,
  MAX_TESTCASES,
  type TestCase,
  type TestCaseDraft,
  type TestCaseFormat,
  testCaseSchema,
} from './schema';
import { readTable, tableColumns } from './table';
import { isXrayJson, readXrayJson } from './xray-json';

export * from './schema';
export { numberedLines, readTable, tableColumns, tableFormat } from './table';
export { readGherkin } from './gherkin';
export { readPlain } from './plain';
export { isXrayJson, readXrayJson } from './xray-json';
export * from './assertions';
export * from './checks';
export * from './map';
export * from './site-api';
export * from './steps';
export * from './run-fix';
export * from './evidence';
export * from './browsers';

/** Formats a person can name; `auto` decides from the file name and the text. */
export type ReadFormat = 'auto' | 'plain' | 'gherkin' | 'csv' | 'testrail' | 'xray';

export interface ReadOptions {
  /** The file name, or "paste" (the default). Its extension helps decide the format. */
  source?: string;
  format?: ReadFormat;
}

/** Which reader a text goes to, when the person did not say. */
export function detectTestCaseFormat(
  text: string,
  source = 'paste',
): Exclude<ReadFormat, 'auto' | 'testrail'> {
  const name = source.toLowerCase();
  if (name.endsWith('.feature')) return 'gherkin';
  if (name.endsWith('.json')) return 'xray';
  if (name.endsWith('.csv')) return 'csv';
  const body = text.trim();
  if (/^[[{]/.test(body)) return 'xray';
  if (/^\s*(?:feature|scenario(?: outline)?|background):/im.test(body)) return 'gherkin';
  // A first line of comma-separated column names that include steps or expected results is a sheet.
  const header = body.split('\n')[0] ?? '';
  if (header.includes(',')) {
    const cols = tableColumns(header.split(',').map((h) => h.replace(/^"|"$/g, '').trim()));
    if (cols.step || cols.expected) return 'csv';
  }
  return 'plain';
}

/**
 * Reads every test case in a text: plain steps, Gherkin, CSV (TestRail and Xray exports included) or
 * Xray JSON. Throws with a sentence a person can act on when nothing usable is in it.
 */
export function readTestCases(input: string, options: ReadOptions = {}): TestCase[] {
  const source = options.source ?? 'paste';
  if (input.length > MAX_TESTCASE_INPUT)
    throw new RangeError(
      `${source} has ${input.length} characters; the reader takes at most ${MAX_TESTCASE_INPUT}. Split it into smaller files.`,
    );
  const text = input.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (!text.trim()) throw new Error(`${source} is empty: paste a test case or give a file that has one.`);
  const chosen =
    !options.format || options.format === 'auto' ? detectTestCaseFormat(text, source) : options.format;
  let drafts: TestCaseDraft[];
  switch (chosen) {
    case 'gherkin':
      drafts = readGherkin(text, source);
      break;
    case 'xray': {
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        // Not JSON: an Xray CSV file named by its format, read as a sheet.
        drafts = readTable(parseCsv(text), source, 'csv');
        break;
      }
      if (!isXrayJson(json)) throw new Error(`${source} is JSON, but not an Xray test with steps.`);
      drafts = readXrayJson(json, source);
      break;
    }
    case 'csv':
    case 'testrail':
      drafts = readTable(parseCsv(text), source, 'csv');
      break;
    case 'plain':
      drafts = text
        .split(/\n\s*(?:-{3,}|={3,})\s*\n/)
        .filter((part) => part.trim())
        .map((part) => readPlain(part, source));
      break;
  }
  return finish(drafts, source);
}

/** Reads every test case in a sheet already turned into rows, as the CLI does with an Excel file. */
export function readTestCaseRows(records: readonly Record<string, string>[], source: string): TestCase[] {
  if (records.length === 0) throw new Error(`${source} has no rows under its header.`);
  return finish(readTable(records, source, 'excel'), source);
}

/** Checks each draft, gives it a unique id and adds the notes every reader shares. */
function finish(drafts: TestCaseDraft[], source: string): TestCase[] {
  const usable = drafts.filter((d) => d.steps.length > 0);
  if (usable.length === 0)
    throw new Error(
      `No steps were found in ${source}. Number the steps (1. Open the page, 2. ...) or give a Steps column.`,
    );
  if (usable.length > MAX_TESTCASES)
    throw new RangeError(
      `${source} has ${usable.length} test cases; read at most ${MAX_TESTCASES} at a time.`,
    );
  const seen = new Map<string, number>();
  return usable.map((d) => {
    const base = (d.id ?? '')
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^[^A-Za-z0-9]+/, '')
      .slice(0, 70);
    const raw = base || idFromTitle(d.title);
    const count = (seen.get(raw) ?? 0) + 1;
    seen.set(raw, count);
    const id = count > 1 ? `${raw}-${count}` : raw;
    const notes = [...(d.notes ?? [])];
    const anyExpected = d.expected.length > 0 || d.steps.some((s) => s.expected.length > 0);
    if (!anyExpected)
      notes.push(
        'No expected result was found, so there is nothing to check yet: add what the tester should see.',
      );
    else {
      const bare = d.steps.filter((s) => s.expected.length === 0).length;
      if (bare === d.steps.length && d.expected.length > 0)
        notes.push('The expected results are for the whole case; they will be checked after the last step.');
    }
    if (!d.url) notes.push('No page address was given; the target app is picked from the steps.');
    if (drafts.length !== usable.length && notes.length < 20)
      notes.push(
        `${drafts.length - usable.length} test case(s) in ${source} had no steps and were left out.`,
      );
    const parsed = testCaseSchema.safeParse({
      version: 1,
      ...d,
      id,
      tags: d.tags.filter((t) => /^@?[\w.:-]{1,40}$/.test(t)),
      notes: notes.slice(0, 20),
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(
        `${d.title} (${source}) could not be read: ${issue?.path.join('.') || 'test case'}: ${issue?.message}`,
      );
    }
    return parsed.data;
  });
}

const FORMAT_NAME: Record<TestCaseFormat, string> = {
  plain: 'manual steps',
  gherkin: 'Gherkin',
  csv: 'CSV',
  excel: 'Excel',
  testrail: 'TestRail export',
  xray: 'Xray export',
};

/** The test case as a person reads it back: Markdown, every step with its data and what to expect. */
export function renderTestCase(tc: TestCase): string {
  const out = [`# ${tc.title}`, '', `Id: ${tc.id}. Read from ${tc.source} as ${FORMAT_NAME[tc.format]}.`];
  if (tc.url) out.push(`Page: ${tc.url}`);
  if (tc.tags.length) out.push(`Tags: ${tc.tags.join(', ')}`);
  if (tc.preconditions.length)
    out.push('', '## Before the test', '', ...tc.preconditions.map((p) => `- ${p}`));
  out.push('', '## Steps', '');
  for (const s of tc.steps) {
    out.push(`${s.n}. ${s.action}`);
    if (s.data) out.push(`   - Data: ${s.data}`);
    for (const e of s.expected) out.push(`   - Expect: ${e}`);
  }
  if (tc.expected.length) out.push('', '## Expected at the end', '', ...tc.expected.map((e) => `- ${e}`));
  if (tc.notes.length) out.push('', '## Check these', '', ...tc.notes.map((n) => `- ${n}`));
  return `${out.join('\n')}\n`;
}

/** How many expected results a test case has: each must become at least one assertion. */
export function expectedCount(tc: TestCase): number {
  return tc.expected.length + tc.steps.reduce((sum, s) => sum + s.expected.length, 0);
}
