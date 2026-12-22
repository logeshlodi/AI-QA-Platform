/**
 * Holds dist/architecture.pdf against tests/baselines/architecture-pdf.json with @aiqa/doc-compare:
 * A4 pages, tagged, a page count inside the baseline's range, every page's title in reading order,
 * and no diagram left as its source text. A change meant to move these updates the baseline file.
 * Every other book in dist/books/manifest.json gets the same checks against its own section titles,
 * with at least a page per section.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PdfInfo } from '@aiqa/doc-compare';
import type { BookRecord } from './pdf';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface PdfBaseline {
  /** The fewest and most pages: the count moves a little with the fonts of the machine that prints. */
  pages: { min: number; max: number };
  /** Each section's title, in the order the PDF prints them. */
  titles: string[];
}

/** Text reduced to letters, digits and single spaces, for comparing titles across machines. */
export const comparable = (text: string): string =>
  text
    .replaceAll(/[^\p{L}\p{N}\s]/gu, '')
    .replaceAll(/\s+/g, ' ')
    .trim();

/** What is wrong with the PDF, in words; empty when it matches its baseline. */
export function problemsIn(pdf: PdfInfo, baseline: PdfBaseline): string[] {
  const problems: string[] = [];
  const { min, max } = baseline.pages;
  if (pdf.pageCount < min || pdf.pageCount > max)
    problems.push(`${pdf.pageCount} pages, expected ${min} to ${max}`);
  // A4 is 595.28 × 841.89 points; Chromium writes 595.92 × 842.88, which rounds to 596 × 843.
  const notA4 = pdf.pageSizes.filter((s) => {
    const [w = 0, h = 0] = s.split('×').map(Number);
    return Math.abs(w - 595) > 1 || Math.abs(h - 842) > 1;
  });
  if (notA4.length) problems.push(`pages that are not A4: ${[...new Set(notA4)].join(', ')}`);
  if (!pdf.tagged) problems.push('the PDF is not tagged, so screen readers cannot follow it');
  // Compared on letters, digits and spaces only: the text a PDF gives back can drop punctuation such as
  // ':' or '(' depending on the fonts of the machine that printed it.
  const text = comparable(pdf.pages.join('\n'));
  let from = 0;
  for (const title of baseline.titles) {
    const wanted = comparable(title);
    const at = text.indexOf(wanted, from);
    if (at < 0) problems.push(`"${title}" is missing or out of order`);
    else from = at + wanted.length;
  }
  const source = pdf.pages.findIndex((p) => /^\s*(flowchart|graph|sequenceDiagram|classDiagram)\b/m.test(p));
  if (source >= 0) problems.push(`page ${source + 1} shows a diagram's source text, not the diagram`);
  return problems;
}

async function main(): Promise<void> {
  const baseline = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'tests', 'baselines', 'architecture-pdf.json'), 'utf8'),
  ) as PdfBaseline;
  // @aiqa/doc-compare is CommonJS TypeScript and this script an ES module, so under tsx its
  // functions arrive on the default export rather than as named ones.
  const docCompare = (await import('@aiqa/doc-compare')) as typeof import('@aiqa/doc-compare') & {
    default?: typeof import('@aiqa/doc-compare');
  };
  const readPdf = docCompare.default?.readPdf ?? docCompare.readPdf;
  const pdf = await readPdf(fs.readFileSync(path.join(ROOT, 'dist', 'architecture.pdf')));
  const problems = problemsIn(pdf, baseline);
  // Every book is checked and reported before the exit, so one run shows every problem.
  let failed = 0;
  if (problems.length) {
    failed++;
    console.error(
      `dist/architecture.pdf (${pdf.pageCount} pages) does not match its baseline:\n  ${problems.join('\n  ')}`,
    );
  } else
    console.log(`dist/architecture.pdf: ${pdf.pageCount} pages, ${baseline.titles.length} sections, tagged.`);

  const manifest = path.join(ROOT, 'dist', 'books', 'manifest.json');
  const books = fs.existsSync(manifest)
    ? (JSON.parse(fs.readFileSync(manifest, 'utf8')) as BookRecord[])
    : [];
  for (const book of books.filter((b) => b.slug !== 'architecture')) {
    const bookPdf = await readPdf(fs.readFileSync(path.join(ROOT, 'dist', book.file)));
    const bookProblems = problemsIn(bookPdf, baselineFor(book));
    if (bookProblems.length) {
      failed++;
      console.error(`dist/${book.file} (${bookPdf.pageCount} pages):\n  ${bookProblems.join('\n  ')}`);
    } else
      console.log(`dist/${book.file}: ${bookPdf.pageCount} pages, ${book.titles.length} sections, tagged.`);
  }
  if (failed) process.exit(1);
}

/** A book's own baseline: the contents and each section title in order, and a page per section at least. */
export function baselineFor(book: BookRecord): PdfBaseline {
  return {
    pages: { min: book.titles.length, max: Number.MAX_SAFE_INTEGER },
    titles: ['Contents', ...book.titles],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main();
