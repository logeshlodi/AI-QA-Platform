// Unit tests for the static live demo build: scripts taken out, a banner added, forms disabled and
// links rewritten.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addBanner,
  BANNER_TEXT,
  disableForms,
  hrefsOf,
  notInDemoPage,
  pageFile,
  pagePath,
  rewriteLinks,
  stripScripts,
  toDemoPage,
} from '../scripts/live-demo-html';

const BASE = '/AI-QA-Platform/demo';

describe('stripScripts', () => {
  it('takes out every script element and every script preload, and leaves stylesheets', () => {
    const html =
      '<head><link rel="stylesheet" href="/a.css"><link rel="preload" as="script" href="/c.js"><link rel="modulepreload" href="/m.js"><script src="/x.js"></script></head><body><p>Runs</p><script>self.__next_f.push([1,"x"])</script></body>';
    expect(stripScripts(html)).toBe(
      '<head><link rel="stylesheet" href="/a.css"></head><body><p>Runs</p></body>',
    );
  });
});

describe('addBanner and disableForms', () => {
  it('puts the banner first in the body, escaped', () => {
    const out = addBanner('<html><body class="x"><main>a</main></body></html>', 'a <b> & c');
    expect(out).toContain('<body class="x"><div role="note" data-live-demo');
    expect(out).toContain('a &lt;b&gt; &amp; c</div><main>');
  });

  it('makes every form inert', () => {
    expect(disableForms('<form action="">x</form><form>y</form>')).toBe(
      '<form inert action="">x</form><form inert>y</form>',
    );
  });
});

describe('pagePath', () => {
  it("reads both the app's root-relative links and the base-path links Next.js writes", () => {
    expect(pagePath('/runs?suite=ui#top', BASE)).toBe('/runs');
    expect(pagePath(`${BASE}/runs/ui-08/`, BASE)).toBe('/runs/ui-08');
    expect(pagePath(BASE, BASE)).toBe('/');
    expect(pagePath('/', BASE)).toBe('/');
  });

  it('is undefined for another site, a fragment or a protocol-relative link', () => {
    expect(pagePath('https://www.saucedemo.com/', BASE)).toBeUndefined();
    expect(pagePath('#main', BASE)).toBeUndefined();
    expect(pagePath('//evil.test/x', BASE)).toBeUndefined();
  });
});

describe('rewriteLinks', () => {
  const saved = new Set(['/', '/runs', '/runs/ui-08']);

  it('points saved pages under the base, and everything else in the app at the "not in the demo" page', () => {
    const html =
      '<a href="/">Overview</a><a class="n" href="/runs?suite=ui">Runs</a><a href="/runs/ui-08">ui-08</a><a href="/auth/logout">Sign out</a><a href="https://playwright.dev">PW</a>';
    expect(rewriteLinks(html, BASE, saved)).toBe(
      `<a href="${BASE}/">Overview</a><a class="n" href="${BASE}/runs/">Runs</a><a href="${BASE}/runs/ui-08/">ui-08</a><a href="${BASE}/not-in-demo/">Sign out</a><a href="https://playwright.dev">PW</a>`,
    );
  });

  it('leaves stylesheets and icons alone: only <a> links are pages', () => {
    const html = `<link rel="stylesheet" href="${BASE}/_next/static/chunks/a.css"><link rel="icon" href="${BASE}/icon.svg?x">`;
    expect(rewriteLinks(html, BASE, saved)).toBe(html);
    expect(hrefsOf(`${html}<a href="/runs">Runs</a>`)).toEqual(['/runs']);
  });
});

describe('toDemoPage and notInDemoPage', () => {
  it('turns a rendered page into a static one: no scripts, a banner, inert forms, links that resolve', () => {
    const out = toDemoPage(
      '<html><body><script>x()</script><form><button>Quarantine</button></form><a href="/admin">Admin</a></body></html>',
      BASE,
      new Set(['/']),
    );
    expect(out).not.toContain('<script');
    expect(out).toContain(BANNER_TEXT);
    expect(out).toContain('<form inert>');
    expect(out).toContain(`href="${BASE}/not-in-demo/"`);
  });

  it('says what is left out and links back to the overview', () => {
    const page = notInDemoPage(BASE, [`${BASE}/_next/static/chunks/a.css`]);
    expect(page).toContain('<h1>Not in the live demo</h1>');
    expect(page).toContain(`href="${BASE}/"`);
    expect(page).toContain(`<link rel="stylesheet" href="${BASE}/_next/static/chunks/a.css">`);
  });
});

describe('pageFile', () => {
  const out = path.resolve('/tmp/demo');

  it("puts each page in its own folder's index.html, the overview at the top", () => {
    expect(pageFile(out, '/')).toBe(path.join(out, 'index.html'));
    expect(pageFile(out, '/runs/ui-08')).toBe(path.join(out, 'runs', 'ui-08', 'index.html'));
    expect(pageFile(out, '/workflows/story-sort-products-20261121100000')).toBe(
      path.join(out, 'workflows', 'story-sort-products-20261121100000', 'index.html'),
    );
  });

  it('refuses any path that could leave the folder or is not a plain page name', () => {
    for (const page of ['/../etc', '/runs/../../x', '/runs/./x', '/runs/%2e%2e', '/a b', '/.hidden'])
      expect(pageFile(out, page), page).toBeUndefined();
  });
});
