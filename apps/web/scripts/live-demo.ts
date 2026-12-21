/**
 * pnpm --filter @aiqa/web demo:build: the live demo, the web app as plain files anyone can open with
 * no sign-in, published with the docs site at /AI-QA-Platform/demo/ (docs.yml).
 *
 * 1. Writes the fixed fixture set (tests/fixtures/seed.ts): recorded runs, heals, agent runs and two
 *    orchestrated runs. Nothing from anyone's own history is read.
 * 2. Builds the app under the demo's path and starts it on that data, with a session secret made for
 *    this run alone, and a read-only viewer session sealed with it (no Keycloak, no admin role).
 * 3. Visits every page reachable from the overview, as that viewer, and saves the HTML each one
 *    rendered, with scripts taken out, a banner on top and forms made inert (live-demo-html.ts).
 * 4. Copies the stylesheets, fonts and images the pages use, and stops the app.
 *
 *   DEMO_OUT=<folder>  where the files go (default: apps/documentation/dist/demo)
 *   DEMO_BASE=<path>   the path it is served under (default: /AI-QA-Platform/demo)
 *   --no-build         reuse the last demo build
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sealSession } from '../src/lib/session';
import { FIXTURE_DIR, seed } from '../tests/fixtures/seed';
import { hrefsOf, notInDemoPage, pageFile, pagePath, toDemoPage } from './live-demo-html';

const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '..', '..');
const BASE = (process.env.DEMO_BASE ?? '/AI-QA-Platform/demo').replace(/\/$/, '');
const OUT = path.resolve(ROOT, process.env.DEMO_OUT ?? 'apps/documentation/dist/demo');
const PORT = 3290;
const ORIGIN = `http://127.0.0.1:${PORT}`;
// Pages that change something, stream, sign in or out, or download: never visited, so never saved.
const SKIP = ['/auth', '/api', '/runs/export', '/healthz', '/signed-out', '/no-access', '/admin'];
const skipped = (page: string) =>
  SKIP.some((s) => page === s || page.startsWith(`${s}/`)) || page.endsWith('/events');

/** The data folders the app reads, all inside the fixture set (as the app's own specs set them). */
function dataEnv(secret: string): NodeJS.ProcessEnv {
  const data = (...p: string[]) => path.join(FIXTURE_DIR, ...p);
  return {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_BASE_PATH: BASE,
    APP_URL: `${ORIGIN}${BASE}`,
    SESSION_SECRET: secret,
    AIQA_ROOT: FIXTURE_DIR,
    AIQA_HISTORY_DIR: data('history'),
    AIQA_HEAL_DIR: data('heals'),
    AIQA_AGENT_LOG: data('agents', 'runs.jsonl'),
    AIQA_CHAT_LOG: data('agents', 'chat.jsonl'),
    AIQA_QUARANTINE_FILE: data('quarantine.json'),
    AIQA_REQUESTS_FILE: data('change-requests.json'),
    AIQA_UX_SCORECARD: data('ux-scorecard.json'),
    AIQA_K6_SUMMARY: data('k6-summary.json'),
    AIQA_MUTATION_REPORT: data('mutation.json'),
    AIQA_WEB_SETTINGS: data('web-settings.json'),
    AIQA_WEB_FLAGS: data('web-flags.json'),
    AIQA_RUNS_DIR: data('runs'),
    AIQA_AUTOMATE_DIR: data('automate'),
    AI_ENABLED: 'false',
    RAG_ENABLED: 'false',
  };
}

async function waitForApp(server: ChildProcess): Promise<void> {
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null)
      throw new Error(`The app stopped while starting (exit ${server.exitCode}).`);
    try {
      if ((await fetch(`${ORIGIN}${BASE}/healthz`)).ok) return;
    } catch {
      // Not listening yet: try again in half a second.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('The app did not answer on /healthz within 60 seconds.');
}

/** Every page reachable from the overview, visited once each, as the read-only viewer. */
async function crawl(cookie: string): Promise<Map<string, string>> {
  const pages = new Map<string, string>();
  // The menu links to most pages; these are reached from elsewhere in the app (or nowhere yet), so
  // the crawl starts from them too.
  const queue = ['/', '/workflows', '/automate', '/products', '/release'];
  while (queue.length) {
    const page = queue.shift()!;
    if (pages.has(page)) continue;
    const res = await fetch(`${ORIGIN}${BASE}${page === '/' ? '' : page}`, {
      headers: { cookie },
      redirect: 'manual',
    });
    if (res.status !== 200 || !res.headers.get('content-type')?.includes('text/html')) {
      console.log(`  left out ${page}: ${res.status} ${res.headers.get('content-type') ?? ''}`);
      continue;
    }
    const html = await res.text();
    pages.set(page, html);
    for (const href of hrefsOf(html)) {
      const next = pagePath(href, BASE);
      if (next && !next.startsWith('/_next') && !skipped(next) && !pages.has(next) && pageFile(OUT, next))
        queue.push(next);
    }
  }
  return pages;
}

/** The stylesheets, fonts and images under .next/static: everything but the scripts. */
function copyStatic(): string[] {
  const from = path.join(APP, '.next', 'static');
  const to = path.join(OUT, '_next', 'static');
  const copied: string[] = [];
  for (const entry of fs.readdirSync(from, { recursive: true, encoding: 'utf8' })) {
    const file = path.join(from, entry);
    if (!fs.statSync(file).isFile() || /\.(m?js|map)$/.test(entry)) continue;
    fs.mkdirSync(path.dirname(path.join(to, entry)), { recursive: true });
    fs.copyFileSync(file, path.join(to, entry));
    copied.push(entry.replaceAll('\\', '/'));
  }
  return copied;
}

export async function buildLiveDemo(options: { build?: boolean } = {}): Promise<number> {
  seed();
  const secret = crypto.randomBytes(32).toString('hex');
  const env = dataEnv(secret);
  const next = path.join(APP, 'node_modules', '.bin', 'next');
  if (options.build !== false) {
    const built = spawnSync(next, ['build'], { cwd: APP, env, stdio: 'inherit' });
    if (built.status !== 0) throw new Error('next build failed.');
  }
  const server = spawn(next, ['start', '--port', String(PORT), '--hostname', '127.0.0.1'], {
    cwd: APP,
    env,
    stdio: 'ignore',
  });
  try {
    await waitForApp(server);
    const token = await sealSession(
      { sub: 'live-demo', name: 'Demo visitor', roles: ['dashboard-viewer'] },
      secret,
    );
    const pages = await crawl(`aiqa_session=${token}`);
    fs.rmSync(OUT, { recursive: true, force: true });
    const saved = new Set(pages.keys());
    for (const [page, html] of pages) {
      // The crawl only queues paths pageFile accepts; checked again here, where the file is written.
      const file = pageFile(OUT, page);
      if (!file) throw new Error(`Refusing to save the page ${page}: not a path inside the demo.`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, toDemoPage(html, BASE, saved));
    }
    // The app's icon is a route (src/app/icon.svg): saved as a file under the name the pages ask for.
    const icon = await fetch(`${ORIGIN}${BASE}/icon.svg`);
    if (icon.ok) fs.writeFileSync(path.join(OUT, 'icon.svg'), Buffer.from(await icon.arrayBuffer()));
    const css = copyStatic()
      .filter((f) => f.endsWith('.css'))
      .map((f) => `${BASE}/_next/static/${f}`);
    fs.mkdirSync(path.join(OUT, 'not-in-demo'), { recursive: true });
    fs.writeFileSync(path.join(OUT, 'not-in-demo', 'index.html'), notInDemoPage(BASE, css));
    // The gate: every saved page carries the banner and no script. The docs site's link check, run
    // after this, then proves every link between the pages resolves.
    const problems = [...pages.keys()].flatMap((page) => {
      const html = fs.readFileSync(pageFile(OUT, page)!, 'utf8');
      return [
        ...(html.includes('<script') ? [`${page}: a script is left in the page`] : []),
        ...(html.includes('data-live-demo') ? [] : [`${page}: no live-demo banner`]),
      ];
    });
    if (problems.length) throw new Error(`The live demo is not ready:\n  ${problems.join('\n  ')}`);
    console.log(`Live demo: ${pages.size} pages in ${path.relative(ROOT, OUT)}, served under ${BASE}/.`);
    return pages.size;
  } finally {
    server.kill();
  }
}

if (require.main === module) {
  buildLiveDemo({ build: !process.argv.includes('--no-build') }).catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
