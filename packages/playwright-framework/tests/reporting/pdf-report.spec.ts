import path from 'node:path';
import { readPdf, renderPdfPages } from '@aiqa/doc-compare';
import { expect as docExpect } from '@aiqa/doc-compare/playwright';
import { renderDashboard, renderPdfReport, type ResultRecord, type StoredRun } from '@aiqa/reporting-engine';
// review-ok: no page objects or target checks needed: it renders a report from recorded data
import { expect, test } from '@playwright/test';

/**
 * The PDF report (`pnpm aiqa report pdf`): the run-history dashboard printed by Chromium. Built from
 * made-up runs, so no recorded history or third-party site is involved.
 */
const runs: StoredRun[] = Array.from({ length: 12 }, (_, i) => {
  const startedAt = new Date(Date.UTC(2026, 10, 1, i)).toISOString();
  const id = `run-${i}`;
  const result = (testId: string, status: ResultRecord['status'], retry = 0): ResultRecord => ({
    runId: id,
    testId,
    retry,
    title: `a test with a fairly long title so the tables have to wrap ${testId}`,
    file: `tests/${testId}.spec.ts`,
    project: 'chromium',
    status,
    durationMs: 1200 + retry * 300,
    errorMessage: status === 'failed' ? `Error: ${testId} broke` : undefined,
  });
  return {
    run: { id, suite: i % 2 ? 'ui' : 'api', startedAt, finishedAt: startedAt, environment: 'local' },
    results: [
      result('a', 'passed'),
      ...(i % 3 ? [result('b', 'passed')] : [result('b', 'failed'), result('b', 'passed', 1)]),
    ],
  };
});

test.describe('PDF report', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium prints PDFs');

  test('comes out as a real PDF', async ({ browser }) => {
    const pdf = await renderPdfReport(browser, runs, { suite: 'ui' });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const pages = pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? [];
    expect(pages.length).toBeGreaterThanOrEqual(1);
    expect(pdf.length).toBeGreaterThan(10_000);
  });

  // The baseline was printed once and reviewed. Text is compared word by word over the whole
  // document, because the line and page breaks move with the fonts of the machine that prints it;
  // Creator (the browser's user agent) and Producer (Skia's version) name the printer, not the report.
  const baseline = path.join(__dirname, 'baselines', 'run-report.pdf');
  // The run table's column names in order. pdf.js may give a repeated header a line of its own, a line
  // per cell, or join it to the row before, so the names are cut out wherever they sit.
  const TABLE_HEADER =
    /Started\s*\(UTC\)\s*Suite\s*Where\s*Commit\s*Tests\s*Passed\s*Failed\s*Flaky\s*Skipped\s*Pass\s*rate(?:\s*Duration)?/;
  const generatedAt = new Date(Date.UTC(2026, 11, 1, 9));

  test('matches its baseline: words, title, language and the structure its tags give', async ({
    browser,
  }) => {
    const pdf = await renderPdfReport(browser, runs, { suite: 'ui', generatedAt });
    await docExpect(pdf).toMatchPdf(baseline, {
      // The running footer (the title, "page 2 of 3") repeats once a page, so it goes; the title is
      // still checked as the document's Title and its first heading. The table's header row repeats
      // at the top of each new page too, at a place that moves with the page breaks, so its text goes
      // as well; its cells are still checked as TH tags, and the repeated copy's NonStruct tags are
      // left out of the structure.
      text: {
        words: true,
        drop: [/page \d+ of \d+$/, /^AI-QA-Platform test report: ui suite$/],
        remove: [TABLE_HEADER],
      },
      ignoreRoles: ['NonStruct'],
      textByPage: false,
      pages: false,
      fonts: false,
      ignoreMetadata: ['CreationDate', 'ModDate', 'Creator', 'Producer'],
    });
  });

  test('is tagged, says its language, and embeds every font it uses', async ({ browser }) => {
    const info = await readPdf(await renderPdfReport(browser, runs, { suite: 'ui', generatedAt }));
    expect(info.tagged).toBe(true);
    expect(info.metadata.Language).toBe('en');
    expect(info.structure.map((s) => s.role)).toEqual(expect.arrayContaining(['H1', 'Table', 'TH', 'TD']));
    expect(info.fonts.filter((f) => !f.embedded)).toEqual([]);
  });

  test('its first page looks as reviewed', { tag: '@visual' }, async ({ browser }) => {
    const [first] = await renderPdfPages(await renderPdfReport(browser, runs, { suite: 'ui', generatedAt }));
    // Per operating system, like every visual baseline here: fonts differ between them.
    expect(first).toMatchSnapshot('run-report-page-1.png', { maxDiffPixelRatio: 0.01 });
  });

  test('nothing in the printed page is wider than the paper', async ({ page }) => {
    // A4 at the report's 12 mm side margins leaves about 700 CSS pixels.
    await page.setViewportSize({ width: 680, height: 1000 });
    await page.setContent(renderDashboard(runs, { print: true }));
    await page.emulateMedia({ media: 'print' });
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(680);
    // eslint-disable-next-line playwright/no-raw-locators -- no <script> may survive into the PDF
    await expect(page.locator('script')).toHaveCount(0);
    // eslint-disable-next-line playwright/no-raw-locators -- the on-screen tip must not reach the PDF; it has no role
    await expect(page.locator('#tip')).toHaveCount(0);
  });
});
