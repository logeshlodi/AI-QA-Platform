/**
 * `pnpm docs:pdf`: the architecture pages printed to one PDF, diagrams drawn, after the site is built.
 * Serves dist/ on a local port, opens the print page (src/pages/print/architecture.astro) in Chromium,
 * waits for every diagram, points the links at the published site and prints. The PDF lands in
 * dist/architecture.pdf, so the site serves it, and the release attaches it. check-pdf.ts then holds
 * it against its baseline.
 */
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const BASE = (process.env.DOCS_BASE ?? '/').replace(/\/?$/, '/');
/** Where the site is published: links in the PDF go there, not to this machine. */
const SITE = process.env.DOCS_SITE ?? 'https://logeshlodi.github.io';
export const OUT = path.join(DIST, 'architecture.pdf');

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

async function main(): Promise<void> {
  if (!fs.existsSync(path.join(DIST, 'print', 'architecture', 'index.html')))
    throw new Error('Build the site first: pnpm --filter @aiqa/documentation build');
  const server = http.createServer((req, res) => {
    const file = fileFor(req.url ?? '/');
    if (!file) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error(`Page error: ${e.message}`));
    await page.goto(`http://127.0.0.1:${port}${BASE}print/architecture/`);
    await page.waitForFunction(() => document.body.dataset.ready === 'true', undefined, { timeout: 60_000 });
    const failed = await page
      .locator('pre.mermaid[data-failed], pre.mermaid:not(:has(svg))')
      .evaluateAll((nodes) =>
        nodes.map((n) => {
          const el = n as HTMLElement;
          return `${el.closest('section')?.id ?? '?'}: ${el.dataset.failed ?? 'not drawn'}`;
        }),
      );
    if (failed.length) throw new Error(`Diagrams that were not drawn:\n  ${failed.join('\n  ')}`);
    await page.evaluate((site) => {
      for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href^="/"]'))
        a.href = site + a.getAttribute('href');
    }, SITE);
    await page.emulateMedia({ media: 'print' });
    await page.pdf({
      path: OUT,
      format: 'A4',
      printBackground: true,
      outline: true,
      tagged: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="font-size:8px;width:100%;text-align:center;color:#666">AI-QA-Platform architecture · <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
      margin: { top: '18mm', right: '16mm', bottom: '20mm', left: '16mm' },
    });
    console.log(`${path.relative(process.cwd(), OUT)}: ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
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
