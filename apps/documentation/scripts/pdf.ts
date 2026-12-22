/**
 * `pnpm docs:pdf`: every book in src/books.ts printed to a PDF, diagrams drawn, after the site is built.
 * Serves dist/ on a local port, opens each print page (src/pages/print/[book].astro) in Chromium,
 * waits for every diagram, points the links at the published site and prints. The architecture lands
 * in dist/architecture.pdf as before; the others in dist/books/<slug>.pdf, with dist/books/manifest.json
 * listing each book's section titles. The site serves them, and the release attaches them. check-pdf.ts
 * then holds the architecture against its baseline and every book against its own titles.
 */
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from '@playwright/test';
import { BOOKS, type Book } from '../src/books';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const BASE = (process.env.DOCS_BASE ?? '/').replace(/\/?$/, '/');
/** Where the site is published: links in the PDF go there, not to this machine. */
const SITE = process.env.DOCS_SITE ?? 'https://logeshlodi.github.io';
export const OUT = path.join(DIST, 'architecture.pdf');
export const BOOKS_DIR = path.join(DIST, 'books');

/** Where a book's PDF goes: the architecture where the site has always served it, the rest under books/. */
export const pdfPath = (slug: string, dist = DIST): string =>
  slug === 'architecture' ? path.join(dist, 'architecture.pdf') : path.join(dist, 'books', `${slug}.pdf`);

export interface BookRecord {
  slug: string;
  title: string;
  /** The PDF, relative to dist/. */
  file: string;
  /** Each section's title, in the order the book prints them. */
  titles: string[];
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

/** The file under dist/ for a request path, or undefined for one outside it or not there. */
export function fileFor(urlPath: string, dist = DIST, base = BASE): string | undefined {
  const pathname = decodeURIComponent(urlPath.split(/[?#]/)[0]!);
  if (!pathname.startsWith(base)) return undefined;
  let file = path.resolve(dist, `.${path.posix.normalize(`/${pathname.slice(base.length)}`)}`);
  if (file !== dist && !file.startsWith(dist + path.sep)) return undefined;
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  return fs.existsSync(file) ? file : undefined;
}

/** Prints one book from its print page; returns its section titles. */
async function printBook(browser: Browser, port: number, book: Book): Promise<BookRecord> {
  const page = await browser.newPage();
  try {
    page.on('pageerror', (e) => console.error(`${book.slug}: page error: ${e.message}`));
    await page.goto(`http://127.0.0.1:${port}${BASE}print/${book.slug}/`);
    await page.waitForFunction(() => document.body.dataset.ready === 'true', undefined, { timeout: 300_000 });
    const failed = await page
      .locator('pre.mermaid[data-failed], pre.mermaid:not(:has(svg))')
      .evaluateAll((nodes) =>
        nodes.map((n) => {
          const el = n as HTMLElement;
          return `${el.closest('section')?.id ?? '?'}: ${el.dataset.failed ?? 'not drawn'}`;
        }),
      );
    if (failed.length)
      throw new Error(`${book.slug}: diagrams that were not drawn:\n  ${failed.join('\n  ')}`);
    const titles = await page
      .locator('section[data-title]')
      .evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset.title ?? ''));
    await page.evaluate((site) => {
      for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href^="/"]'))
        a.href = site + a.getAttribute('href');
    }, SITE);
    await page.emulateMedia({ media: 'print' });
    const out = pdfPath(book.slug);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await page.pdf({
      path: out,
      format: 'A4',
      printBackground: true,
      outline: true,
      tagged: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#666">${book.title.replaceAll('<', '&lt;')} · <span class="pageNumber"></span> of <span class="totalPages"></span></div>`,
      margin: { top: '18mm', right: '16mm', bottom: '20mm', left: '16mm' },
    });
    console.log(`${path.relative(process.cwd(), out)}: ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
    return {
      slug: book.slug,
      title: book.title,
      file: path.relative(DIST, out).split(path.sep).join('/'),
      titles,
    };
  } finally {
    await page.close();
  }
}

async function main(): Promise<void> {
  if (!fs.existsSync(path.join(DIST, 'print', 'architecture', 'index.html')))
    throw new Error('Build the site first: pnpm --filter @aiqa/documentation build');
  // `--only <slug>` prints one book, for trying a change locally.
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : undefined;
  const server = http.createServer((req, res) => {
    const file = fileFor(req.url ?? '/');
    if (!file) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  // PDF_CHROME=<path to a Chrome or Chromium> prints with an installed browser, where Playwright's own
  // download is blocked or does not match; unset, the bundled Chromium is used as in CI.
  const browser = await chromium.launch({ executablePath: process.env.PDF_CHROME || undefined });
  try {
    const records: BookRecord[] = [];
    for (const book of BOOKS.filter((b) => !only || b.slug === only))
      records.push(await printBook(browser, port, book));
    fs.mkdirSync(BOOKS_DIR, { recursive: true });
    fs.writeFileSync(path.join(BOOKS_DIR, 'manifest.json'), `${JSON.stringify(records, null, 2)}\n`);
  } finally {
    await browser.close();
    server.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
