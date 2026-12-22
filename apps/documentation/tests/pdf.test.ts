// Unit tests for the PDF books: serving dist/ under the base path, the book list, and comparing
// each print with its baseline.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PdfInfo } from '@aiqa/doc-compare';
import { problemsIn, type PdfBaseline } from '../scripts/check-pdf';
import { fileFor } from '../scripts/pdf';

describe('architecture PDF', () => {
  it('serves only files inside dist/, under the base path', () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-dist-'));
    fs.mkdirSync(path.join(dist, 'print', 'architecture'), { recursive: true });
    fs.writeFileSync(path.join(dist, 'print', 'architecture', 'index.html'), '<p>');
    fs.writeFileSync(path.join(dist, 'a.js'), '');
    expect(fileFor('/base/print/architecture/', dist, '/base/')).toBe(
      path.join(dist, 'print', 'architecture', 'index.html'),
    );
    expect(fileFor('/base/a.js?v=1', dist, '/base/')).toBe(path.join(dist, 'a.js'));
    expect(fileFor('/base/../../etc/passwd', dist, '/base/')).toBeUndefined();
    expect(fileFor('/base/%2e%2e/%2e%2e/etc/passwd', dist, '/base/')).toBeUndefined();
    expect(fileFor('/other/a.js', dist, '/base/')).toBeUndefined();
    expect(fileFor('/base/missing.js', dist, '/base/')).toBeUndefined();
  });

  const baseline: PdfBaseline = { pages: { min: 2, max: 5 }, titles: ['Contents', 'Architecture: mobile'] };
  const pdf = (pages: string[], over: Partial<PdfInfo> = {}): PdfInfo => ({
    metadata: {},
    pageCount: pages.length,
    pageSizes: pages.map(() => '596 × 843'),
    pages,
    fonts: [],
    tagged: true,
    structure: [],
    ...over,
  });

  it('passes a PDF that matches its baseline', () => {
    expect(problemsIn(pdf(['Contents', 'Architecture:\nmobile', 'More']), baseline)).toEqual([]);
  });

  it('says what differs: page count, size, tags, order and undrawn diagrams', () => {
    const problems = problemsIn(
      pdf(['Architecture: mobile', 'Contents', 'flowchart LR\n A --> B', 'x', 'y', 'z'], {
        pageSizes: ['612 × 792', '595 × 842', '595 × 842', '595 × 842', '595 × 842', '595 × 842'],
        tagged: false,
      }),
      baseline,
    );
    expect(problems).toEqual([
      '6 pages, expected 2 to 5',
      'pages that are not A4: 612 × 792',
      'the PDF is not tagged, so screen readers cannot follow it',
      '"Architecture: mobile" is missing or out of order',
      "page 3 shows a diagram's source text, not the diagram",
    ]);
  });
});

describe('PDF books', () => {
  it('names every book once, with pages', async () => {
    const { BOOKS } = await import('../src/books');
    const slugs = BOOKS.map((b) => b.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const book of BOOKS) expect(book.pages.length, book.slug).toBeGreaterThan(0);
    expect(slugs).toEqual(
      expect.arrayContaining([
        'architecture',
        'master-learning-guide',
        'interview-preparation',
        'playwright-complete-guide',
        'typescript-complete-guide',
        'kubernetes-complete-guide',
        'docker-complete-guide',
        'ai-qa-guide',
      ]),
    );
  });

  it('keeps the architecture where the site has always served it, and the rest under books/', async () => {
    const { pdfPath } = await import('../scripts/pdf');
    expect(pdfPath('architecture', '/d')).toBe(path.join('/d', 'architecture.pdf'));
    expect(pdfPath('ai-qa-guide', '/d')).toBe(path.join('/d', 'books', 'ai-qa-guide.pdf'));
  });

  it('checks a book against its own section titles', async () => {
    const { baselineFor } = await import('../scripts/check-pdf');
    expect(baselineFor({ slug: 's', title: 'S', file: 'books/s.pdf', titles: ['A', 'B'] })).toEqual({
      pages: { min: 2, max: Number.MAX_SAFE_INTEGER },
      titles: ['Contents', 'A', 'B'],
    });
  });
});
