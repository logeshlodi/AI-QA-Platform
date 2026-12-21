/**
 * The changes the live demo makes to each page the web app rendered, before it is published as plain
 * files (scripts/live-demo.ts). Kept apart, and free of any I/O, so the unit test can check each one.
 *
 * Scripts are taken out: on a static host the app's client code would ask a server for data that is
 * not there. Every page is rendered on the server, so tables, charts and text are all in the HTML.
 * Strings are scanned with indexOf rather than a regular expression over the whole tag, so the time
 * taken stays linear in the page's size.
 */
import path from 'node:path';

/** The text of the banner on top of every page. */
export const BANNER_TEXT =
  'Live demo: recorded data from the fixture set, read only. Buttons that would change something do nothing here.';

/** Removes every <script>…</script> element and every link that preloads a script. */
export function stripScripts(html: string): string {
  let out = '';
  let at = 0;
  for (;;) {
    const open = html.indexOf('<script', at);
    if (open < 0) break;
    const close = html.indexOf('</script>', open);
    if (close < 0) break;
    out += html.slice(at, open);
    at = close + '</script>'.length;
  }
  out += html.slice(at);
  return removeTags(out, '<link', (tag) => /\bas="script"|rel="modulepreload"/.test(tag));
}

/** Removes each tag that starts with `start` and that `match` says yes to (tags with no body). */
function removeTags(html: string, start: string, match: (tag: string) => boolean): string {
  let out = '';
  let at = 0;
  for (;;) {
    const open = html.indexOf(start, at);
    if (open < 0) break;
    const end = html.indexOf('>', open);
    if (end < 0) break;
    const tag = html.slice(open, end + 1);
    out += html.slice(at, open) + (match(tag) ? '' : tag);
    at = end + 1;
  }
  return out + html.slice(at);
}

/** The banner, as the first thing inside <body>. */
export function addBanner(html: string, text = BANNER_TEXT): string {
  const body = html.indexOf('<body');
  const end = body < 0 ? -1 : html.indexOf('>', body);
  if (end < 0) return html;
  const banner =
    '<div role="note" data-live-demo style="background:#fff4ce;color:#3b2f00;padding:8px 16px;font:14px/1.4 system-ui,sans-serif;border-bottom:1px solid #e0c96a">' +
    escapeHtml(text) +
    '</div>';
  return html.slice(0, end + 1) + banner + html.slice(end + 1);
}

/** Every form made inert: without its server, submitting one would only reach a 405 page. */
export const disableForms = (html: string): string => html.replaceAll('<form', '<form inert');

/**
 * A link's page in the app, without its query or fragment: `/runs?x=1#t` -> `/runs`. The app's own
 * links are root-relative (`/runs`); links Next.js writes carry the base path (`/AI-QA-Platform/demo/…`).
 * Anything else (another site, a fragment, `//host`) is not a page of the app: undefined.
 */
export function pagePath(href: string, base: string): string | undefined {
  if (!href.startsWith('/') || href.startsWith('//')) return undefined;
  let rest = href;
  if (
    href === base ||
    href.startsWith(`${base}/`) ||
    href.startsWith(`${base}?`) ||
    href.startsWith(`${base}#`)
  )
    rest = href.slice(base.length);
  const cut = [rest.indexOf('?'), rest.indexOf('#')].filter((i) => i >= 0);
  const pathPart = cut.length ? rest.slice(0, Math.min(...cut)) : rest;
  return pathPart.replace(/\/$/, '') || '/';
}

/**
 * The file a page is saved to, or undefined when the page's path is not one this demo writes: each
 * segment letters, digits, dots, dashes or underscores, none of them `.` or `..`, and the result
 * inside `out`. The pages come from the app this script started, but a run id or a link in the data
 * could still hold a path; nothing is written outside the demo's folder.
 */
export function pageFile(out: string, page: string): string | undefined {
  const segments = page.split('/').filter(Boolean);
  if (!segments.every((s) => /^[A-Za-z0-9][\w.-]*$/.test(s) && s !== '..')) return undefined;
  const root = path.resolve(out);
  const file = path.resolve(root, ...segments, 'index.html');
  return file.startsWith(root + path.sep) ? file : undefined;
}

/** Every link's href in the page, in order: <a> elements only, not stylesheets or icons. */
export const hrefsOf = (html: string): string[] =>
  [...html.matchAll(/<a\b[^>]*?href="([^"]*)"/g)].map((m) => m[1]!);

/**
 * Links to pages that were saved keep their path (the query is dropped: each page was saved once);
 * links to anything else in the app (sign-out, the admin area, downloads) go to the "not in the demo"
 * page instead of a 404. Links outside the app are left alone.
 */
export function rewriteLinks(html: string, base: string, saved: ReadonlySet<string>): string {
  return html.replace(/<a\b([^>]*?)href="([^"]*)"/g, (whole, before: string, href: string) => {
    const page = pagePath(href, base);
    if (page === undefined || page.startsWith('/_next/')) return whole;
    const target = saved.has(page) ? `${base}${page === '/' ? '/' : `${page}/`}` : `${base}/not-in-demo/`;
    return `<a${before}href="${target}"`;
  });
}

/** All of the above, in order. */
export function toDemoPage(html: string, base: string, saved: ReadonlySet<string>): string {
  return rewriteLinks(disableForms(addBanner(stripScripts(html))), base, saved);
}

/** The page every link to something left out of the demo goes to. */
export function notInDemoPage(base: string, stylesheets: readonly string[]): string {
  const links = stylesheets.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('');
  return addBanner(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Not in the live demo</title>${links}</head><body><main style="max-width:640px;margin:48px auto;font:16px/1.5 system-ui,sans-serif;padding:0 16px"><h1>Not in the live demo</h1><p>This page signs you in or out, changes something, or downloads a file, so it needs the app's server. Run the web app yourself to try it: see the repository's README, "Run it".</p><p><a href="${base}/">Back to the overview</a></p></main></body></html>`,
  );
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
