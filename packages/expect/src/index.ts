/**
 * @aiqa/expect: Playwright matchers for the checks this platform makes again and again, each with a
 * failure message that says what was expected and what was there.
 *
 *   import { expect } from '@aiqa/expect';
 *   await expect(page).toShowToast('Order placed');
 *   await expect(page.getByRole('table')).toHaveTableRow({ Name: 'Backpack', Price: '$29.99' });
 *   await expect(download).toBeDownloaded({ name: /report.*\.pdf$/, minBytes: 1000 });
 *   await expect(response).toMatchApiSchema(orderSchema);
 *   await expect(page).toPassAxe();
 *
 * Locator matchers retry like Playwright's own until the timeout. Each reports the positive result
 * (did the page show the toast?); Playwright applies .not itself.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect as base, type APIResponse, type Download, type Locator, type Page } from '@playwright/test';
import type { z } from 'zod';

type Result = { pass: boolean; message: () => string; name: string; expected?: unknown; actual?: unknown };
const DEFAULT_TIMEOUT = 5_000;

/** Waits until `probe` returns a passing result or the timeout ends; returns the last result. */
async function retry(probe: () => Promise<{ pass: boolean; actual: unknown }>, timeout = DEFAULT_TIMEOUT) {
  const deadline = Date.now() + timeout;
  let last = await probe();
  while (!last.pass && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
    last = await probe();
  }
  return last;
}

/** The text of each cell of each row, keyed by its column header. */
async function tableRows(table: Locator): Promise<Record<string, string>[]> {
  return table.evaluate((el) => {
    const rows = [...el.querySelectorAll('tr')];
    const headerRow = rows.find((r) => r.querySelector('th'));
    const headers = headerRow
      ? [...headerRow.querySelectorAll('th')].map((h) => h.textContent?.trim() ?? '')
      : [];
    return rows
      .filter((r) => r !== headerRow)
      .map((r) => {
        const cells = [...r.querySelectorAll('td,th')].map((c) => c.textContent?.trim() ?? '');
        return Object.fromEntries(cells.map((text, i) => [headers[i] ?? String(i), text]));
      });
  });
}

export const expect = base.extend({
  /** A toast: a live region (role status or alert) that shows the text. */
  async toShowToast(page: Page, text: string | RegExp, options: { timeout?: number } = {}): Promise<Result> {
    const toasts = page.getByRole('status').or(page.getByRole('alert'));
    const last = await retry(async () => {
      const all = await toasts.allInnerTexts();
      return {
        pass: all.some((t) => (typeof text === 'string' ? t.includes(text) : text.test(t))) !== this.isNot,
        actual: all,
      };
    }, options.timeout);
    return {
      name: 'toShowToast',
      pass: last.pass !== this.isNot,
      expected: text,
      actual: last.actual,
      message: () =>
        `${this.utils.matcherHint('toShowToast', 'page', 'text', { isNot: this.isNot })}\n\n` +
        `Expected a toast ${this.isNot ? 'not ' : ''}showing ${this.utils.printExpected(text)}\n` +
        `Toasts on the page: ${this.utils.printReceived(last.actual)}`,
    };
  },

  /** A row whose cells under the named columns have these texts (exact, or a pattern). */
  async toHaveTableRow(
    table: Locator,
    cells: Record<string, string | RegExp>,
    options: { timeout?: number } = {},
  ): Promise<Result> {
    const matches = (row: Record<string, string>) =>
      Object.entries(cells).every(([col, want]) => {
        const got = row[col];
        return got !== undefined && (typeof want === 'string' ? got === want : want.test(got));
      });
    const last = await retry(async () => {
      const rows = await tableRows(table);
      return { pass: rows.some(matches) !== this.isNot, actual: rows };
    }, options.timeout);
    return {
      name: 'toHaveTableRow',
      pass: last.pass !== this.isNot,
      expected: cells,
      actual: last.actual,
      message: () =>
        `${this.utils.matcherHint('toHaveTableRow', 'table', 'cells', { isNot: this.isNot })}\n\n` +
        `Expected ${this.isNot ? 'no ' : 'a '}row with ${this.utils.printExpected(cells)}\n` +
        `Rows: ${this.utils.printReceived(last.actual)}`,
    };
  },

  /** A finished download with this file name and at least this many bytes. */
  async toBeDownloaded(
    download: Download,
    want: { name?: string | RegExp; minBytes?: number } = {},
  ): Promise<Result> {
    const failure = await download.failure();
    const name = download.suggestedFilename();
    // saveAs, not path(): path() is not available when the browser runs remotely (a shared browser
    // server, as in the Kubernetes run), saveAs copies the file here in both cases.
    let size = 0;
    if (!failure) {
      const { mkdtemp, rm, stat } = await import('node:fs/promises');
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      const dir = await mkdtemp(join(tmpdir(), 'aiqa-download-'));
      try {
        const copy = join(dir, name || 'download');
        await download.saveAs(copy);
        ({ size } = await stat(copy));
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
    const nameOk =
      want.name === undefined || (typeof want.name === 'string' ? name === want.name : want.name.test(name));
    const pass = !failure && nameOk && size >= (want.minBytes ?? 1);
    return {
      name: 'toBeDownloaded',
      pass,
      expected: want,
      actual: { name, size, failure },
      message: () =>
        `${this.utils.matcherHint('toBeDownloaded', 'download', 'file', { isNot: this.isNot })}\n\n` +
        `Expected ${this.utils.printExpected(want)}\nGot ${this.utils.printReceived({ name, bytes: size, failure })}`,
    };
  },

  /** An API response whose status is in the 2xx range (or the one given) and whose JSON body parses. */
  async toMatchApiSchema(
    response: APIResponse,
    schema: z.ZodType,
    options: { status?: number } = {},
  ): Promise<Result> {
    const statusOk = options.status === undefined ? response.ok() : response.status() === options.status;
    let issues: string[] = [];
    try {
      const parsed = schema.safeParse(await response.json());
      if (!parsed.success)
        issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    } catch {
      issues = ['the body is not JSON'];
    }
    const pass = statusOk && issues.length === 0;
    return {
      name: 'toMatchApiSchema',
      pass,
      expected: options.status ?? '2xx',
      actual: response.status(),
      message: () =>
        `${this.utils.matcherHint('toMatchApiSchema', 'response', 'schema', { isNot: this.isNot })}\n\n` +
        `${response.url()} answered ${response.status()}` +
        `${statusOk ? '' : ` (expected ${options.status ?? 'a 2xx status'})`}\n` +
        (issues.length
          ? `Schema problems:\n${issues.map((i) => `  - ${i}`).join('\n')}`
          : 'The body matches the schema.'),
    };
  },

  /** No axe-core violations at the given WCAG levels (default: WCAG 2.2 A and AA). */
  async toPassAxe(page: Page, options: { tags?: string[]; exclude?: string[] } = {}): Promise<Result> {
    let builder = new AxeBuilder({ page }).withTags(
      options.tags ?? ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
    );
    for (const selector of options.exclude ?? []) builder = builder.exclude(selector);
    const { violations } = await builder.analyze();
    const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help} - ${v.nodes.length} element(s)`);
    return {
      name: 'toPassAxe',
      pass: violations.length === 0,
      expected: [],
      actual: summary,
      message: () =>
        `${this.utils.matcherHint('toPassAxe', 'page', '', { isNot: this.isNot })}\n\n` +
        (violations.length
          ? `Accessibility violations:\n${summary.map((s) => `  - ${s}`).join('\n')}`
          : 'No violations.'),
    };
  },
});
