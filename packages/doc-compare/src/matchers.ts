/**
 * Matchers for Vitest and Playwright, the same object for both (each runner's expect.extend accepts it):
 *
 *   await expect(download).toMatchPdf('baselines/run-report.pdf', { text: { masks: [/\d+ ms/] } });
 *   await expect(csvText).toMatchCsv(baselineCsv, { key: 'sku', ignore: ['exportedAt'] });
 *   await expect(xlsx).toMatchExcel('baselines/runs.xlsx', { tolerance: 0.01 });
 *
 * What a matcher receives may be the content itself (a Buffer, or for CSV, JSON and XML a string), a
 * Playwright Download, or `{ path }` naming a file. The expected side may be content or a file path.
 *
 * Baselines: when the expected side names a file that does not exist yet, the matcher writes what it
 * received there and passes, so the first run records the baseline for a person to review and commit.
 * On CI (CI=true) a missing baseline fails instead. AIQA_UPDATE_BASELINES=1 rewrites every baseline a
 * run touches, for a change that is meant to alter the documents.
 */
import fs from 'node:fs';
import path from 'node:path';
import { compareExcel, type ExcelOptions } from './excel';
import { compareImages, type ImageOptions } from './images';
import { comparePdf, type PdfOptions } from './pdf';
import { compareJson, compareXml, type StructuredOptions } from './structured';
import { compareCsv, type TableOptions } from './tables';
import { compareWord } from './word';
import type { TextOptions } from './text';

/** What a matcher can be given: content, a Download, or a file. */
export type DocumentSource =
  Buffer | Uint8Array | string | { path(): Promise<string | null> } | { path: string };

type Result = { pass: boolean; message: () => string };

const isFile = (s: unknown): s is { path: string } =>
  typeof s === 'object' && s !== null && typeof (s as { path?: unknown }).path === 'string';
const isDownload = (s: unknown): s is { path(): Promise<string | null> } =>
  typeof s === 'object' && s !== null && typeof (s as { path?: unknown }).path === 'function';

/** The bytes of a source. A string is content when `stringIsContent`, otherwise a file path. */
async function bytesOf(source: DocumentSource, stringIsContent: boolean): Promise<Buffer> {
  if (Buffer.isBuffer(source)) return source;
  if (source instanceof Uint8Array) return Buffer.from(source);
  if (typeof source === 'string')
    return stringIsContent ? Buffer.from(source, 'utf8') : fs.readFileSync(source);
  if (isDownload(source)) {
    const file = await source.path();
    if (!file) throw new Error('the download has no file: it failed or was cancelled');
    return fs.readFileSync(file);
  }
  if (isFile(source)) return fs.readFileSync(source.path);
  throw new Error('expected a Buffer, a string, a Playwright Download or { path }');
}

/**
 * The expected bytes, or a verdict already reached about the baseline. Content strings for text
 * formats are content when they do not look like a file path; a path is a single line ending in an
 * extension.
 */
async function expectedOf(
  expected: DocumentSource,
  actual: Buffer,
  textFormat: boolean,
): Promise<{ bytes: Buffer } | { verdict: Result }> {
  const asPath =
    typeof expected === 'string' &&
    (!textFormat || /^[^\n]+\.(pdf|xlsx|csv|json|xml|docx|png)$/i.test(expected))
      ? expected
      : isFile(expected)
        ? expected.path
        : undefined;
  if (!asPath) return { bytes: await bytesOf(expected, textFormat) };
  // Reading the baseline straight away, rather than asking first whether it exists, leaves no gap
  // in which the file could change between the check and the read.
  let baseline: Buffer | undefined;
  try {
    baseline = fs.readFileSync(asPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (baseline && process.env.AIQA_UPDATE_BASELINES !== '1') return { bytes: baseline };
  if (!baseline && process.env.CI === 'true')
    return {
      verdict: {
        pass: false,
        message: () =>
          `${asPath} — the baseline is missing breaks "compare each file with a baseline": nothing is checked. Run the test locally to record it, review it, and commit it.`,
      },
    };
  fs.mkdirSync(path.dirname(asPath), { recursive: true });
  fs.writeFileSync(asPath, actual);
  return {
    verdict: { pass: true, message: () => `recorded the baseline ${asPath}; review and commit it` },
  };
}

function verdict(kind: string, differences: string[]): Result {
  const pass = differences.length === 0;
  const shown = differences.slice(0, 50);
  const more = differences.length - shown.length;
  return {
    pass,
    message: () =>
      pass
        ? `expected the ${kind} to differ from the baseline, but it matches`
        : `the ${kind} differs from the baseline in ${differences.length} way${differences.length === 1 ? '' : 's'}:\n` +
          shown.map((d) => `  - ${d}`).join('\n') +
          (more > 0 ? `\n  … and ${more} more` : ''),
  };
}

/** One matcher: read both sides, then compare them with `compare`. */
function matcher<O>(
  kind: string,
  textFormat: boolean,
  compare: (e: Buffer, a: Buffer, options: O) => Promise<string[]> | string[],
) {
  return async function (
    this: unknown,
    received: DocumentSource,
    expected: DocumentSource,
    options?: O,
  ): Promise<Result> {
    const actual = await bytesOf(received, textFormat);
    const baseline = await expectedOf(expected, actual, textFormat);
    if ('verdict' in baseline) return baseline.verdict;
    return verdict(kind, await compare(baseline.bytes, actual, options ?? ({} as O)));
  };
}

const utf8 = (b: Buffer) => b.toString('utf8');

export const docMatchers = {
  toMatchPdf: matcher<PdfOptions>('PDF', false, comparePdf),
  toMatchExcel: matcher<ExcelOptions>('workbook', false, compareExcel),
  toMatchCsv: matcher<TableOptions>('CSV', true, (e, a, o) => compareCsv(utf8(e), utf8(a), o)),
  toMatchWord: matcher<TextOptions>('Word document', false, compareWord),
  toMatchJsonDocument: matcher<StructuredOptions>('JSON', true, (e, a, o) =>
    compareJson(JSON.parse(utf8(e)), JSON.parse(utf8(a)), o),
  ),
  toMatchXml: matcher<StructuredOptions>('XML', true, (e, a, o) => compareXml(utf8(e), utf8(a), o)),
  toMatchImage: matcher<ImageOptions>('image', false, (e, a, o) => compareImages(e, a, o).differences),
};

/** The matchers' signatures, for a runner's `Matchers` interface. */
export interface DocMatchers<R = unknown> {
  toMatchPdf(expected: DocumentSource, options?: PdfOptions): Promise<R>;
  toMatchExcel(expected: DocumentSource, options?: ExcelOptions): Promise<R>;
  toMatchCsv(expected: DocumentSource, options?: TableOptions): Promise<R>;
  toMatchWord(expected: DocumentSource, options?: TextOptions): Promise<R>;
  toMatchJsonDocument(expected: DocumentSource, options?: StructuredOptions): Promise<R>;
  toMatchXml(expected: DocumentSource, options?: StructuredOptions): Promise<R>;
  toMatchImage(expected: DocumentSource, options?: ImageOptions): Promise<R>;
}
