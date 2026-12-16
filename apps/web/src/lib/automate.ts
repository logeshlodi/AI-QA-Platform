// The paste box on the automate page (Phase 11, Sprint A4): a tester pastes a test case in whatever
// format they have it, and the page reads it back so they can confirm it was understood before
// anything is generated. The web app only reads: it writes nothing to the repository. The page then
// offers the pasted text as a file and the one `aiqa automate` command that takes it from there, so
// generating, running and approving stay on the person's own machine, where they review the diff
// (ADR 0014). Rules only: the reader needs no model (ADR 0004).
import { MAX_TESTCASE_INPUT, readTestCases, type TestCase } from '@aiqa/ai-agents';
import { z } from 'zod';

/** The formats the paste box offers; `auto` lets the reader decide from the text. */
export const PASTE_FORMATS = ['auto', 'plain', 'gherkin', 'csv', 'testrail', 'xray'] as const;
export type PasteFormat = (typeof PASTE_FORMATS)[number];

/** At most this many cases are shown back; the rest are counted, and the CLI still reads them all. */
export const MAX_SHOWN = 20;

/** What the form sends. The text is checked here as well as in the browser: a server action is a POST anyone can make. */
export const pasteSchema = z.object({
  text: z.string().max(MAX_TESTCASE_INPUT, `Paste at most ${MAX_TESTCASE_INPUT} characters at a time.`),
  format: z.enum(PASTE_FORMATS).catch('auto'),
});

/**
 * What the page shows. `idle`: nothing read yet. `error`: a sentence saying what to change. `read`: the
 * cases, the file name to save the paste as and the command to run on it.
 */
export type PasteResult =
  | { state: 'idle' }
  | { state: 'error'; message: string }
  | {
      state: 'read';
      cases: TestCase[];
      /** How many cases the text holds, which is more than `cases` when it has over MAX_SHOWN. */
      total: number;
      fileName: string;
      command: string;
    };

/** The file name the paste is saved under: the first case's id, with the extension the CLI reads it by. */
export function pasteFileName(text: string, cases: readonly TestCase[]): string {
  const id = cases[0]?.id ?? 'test-case';
  const format = cases[0]?.format ?? 'plain';
  const extension =
    format === 'gherkin'
      ? 'feature'
      : format === 'xray'
        ? /^\s*[[{]/.test(text)
          ? 'json'
          : 'csv'
        : format === 'csv' || format === 'testrail' || format === 'excel'
          ? 'csv'
          : 'txt';
  return `${id}.${extension}`;
}

/**
 * The command that takes a saved paste on: generate the spec, run it with a trace, review it and write
 * the evidence pack. The folder is under .aiqa/, which git ignores, so the saved file is never
 * committed by accident. A format the person chose is passed on, since the extension alone may lead
 * the reader to another one.
 */
export function automateCommand(fileName: string, format: PasteFormat): string {
  const chosen = format === 'auto' ? '' : ` --format ${format}`;
  return `pnpm aiqa automate .aiqa/testcases/${fileName}${chosen} --generate --run`;
}

/** Reads a paste the way `aiqa automate` would, and turns any failure into a sentence for the page. */
export function readPaste(input: unknown): PasteResult {
  const parsed = pasteSchema.safeParse(input);
  if (!parsed.success)
    return { state: 'error', message: parsed.error.issues[0]?.message ?? 'The form could not be read.' };
  const { text, format } = parsed.data;
  if (!text.trim()) return { state: 'error', message: 'Paste a test case first: the box is empty.' };
  let cases: TestCase[];
  try {
    cases = readTestCases(text, { source: 'paste', format });
  } catch (error) {
    // The reader's messages are written for people ("No steps were found in paste. Number the steps…").
    return { state: 'error', message: (error as Error).message };
  }
  const fileName = pasteFileName(text, cases);
  return {
    state: 'read',
    cases: cases.slice(0, MAX_SHOWN),
    total: cases.length,
    fileName,
    command: automateCommand(fileName, format),
  };
}
