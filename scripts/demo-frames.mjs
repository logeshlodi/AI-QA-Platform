#!/usr/bin/env node
// Frames for the README's demo GIF, from this machine's real output: each command is run, its
// output drawn as a terminal window, and the run-history dashboard captured. Frames go to
// .aiqa/demo/; with ffmpeg on the PATH they are also joined into docs/assets/demo.gif.
//
//   node scripts/demo-frames.mjs
//
// Needs: pnpm install, Chromium (pnpm browsers) and the internet (SauceDemo and the UI playground).
// The first scene records the run the others read, so no earlier run is needed. In GitHub Actions the
// Demo GIF workflow (.github/workflows/demo-gif.yml) runs this and keeps the GIF as an artifact.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
// The repository root does not depend on Playwright; the framework package does.
const { chromium } = createRequire(path.join(root, 'packages', 'playwright-framework', 'package.json'))(
  '@playwright/test',
);
const out = path.join(root, '.aiqa', 'demo');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const ANSI = /\u001b\[[0-9;]*m/g;
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// The CLI runs through this node and tsx directly: a shell's `pnpm` can be another install's
// corepack shim (nvm on Windows) that fails before the command starts.
const tsxCli = createRequire(path.join(root, 'package.json')).resolve('tsx/cli');
const AIQA = `"${process.execPath}" "${tsxCli}" packages/cli/src/bin.ts`;

function run(command) {
  // Fixed commands from this script's own list of demo steps.
  // nosemgrep
  const r = spawnSync(command.replace(/^pnpm -s aiqa\b/, AIQA), {
    cwd: root,
    shell: true,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  return `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(ANSI, '').trimEnd();
}

/** A terminal window: the command, then the first lines of what it printed. */
function terminal(title, command, output, maxLines = 30) {
  const lines = output.split('\n');
  const shown = lines.slice(0, maxLines).join('\n') + (lines.length > maxLines ? '\n…' : '');
  return `<!doctype html><meta charset="utf-8"><style>
  body{margin:0;background:#0d1117;font:15px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;color:#e6edf3}
  .bar{background:#161b22;padding:10px 16px;color:#8b949e;font-family:system-ui,sans-serif;font-size:14px}
  .bar b{color:#e6edf3}
  pre{margin:0;padding:18px 20px;white-space:pre-wrap;word-break:break-word}
  .cmd{color:#7ee787} .cmd::before{content:'$ ';color:#8b949e}
  </style><div class="bar"><b>${escape(title)}</b></div><pre><span class="cmd">${escape(command)}</span>
${escape(shown)}</pre>`;
}

// The roadmap's 60-second story: a run fails, triage says why, the bug is written up, a broken
// locator is healed, the heal becomes a patch a person reviews, and the dashboard shows the run.
// Scene 1 keeps the config's reporters: the history reporter records the run that triage, the bug
// report and the dashboard read. The failing spec exists only while its scene runs: it asks for two items in the cart after adding
// The failing spec asks for seven products where SauceDemo lists six, so it fails the same way every
// time. It is a plain value check: a locator assertion's call log reads to triage's rules as a
// locator problem.
const DEMO_SPEC = 'packages/playwright-framework/tests/journeys/zz-demo-failure.spec.ts';
const FRAMEWORK = 'pnpm --filter @aiqa/playwright-framework exec';
// Scenes 4 and 5: a page object whose id locator goes stale, and a spec that heals it through the
// framework's own healer fixture, so the heal is recorded where heal-review reads it. Both files are
// removed after scene 5; the heal stays in the framework's .aiqa store like any other.
const DEMO_PAGE = 'packages/playwright-framework/src/pages/zz-demo/pay.page.ts';
const DEMO_HEAL = 'packages/playwright-framework/tests/healing/zz-demo-heal.spec.ts';
const writeHealDemo = () => {
  fs.mkdirSync(path.dirname(path.join(root, DEMO_PAGE)), { recursive: true });
  fs.writeFileSync(
    path.join(root, DEMO_PAGE),
    [
      "import type { Page } from '@playwright/test';",
      '',
      'export class PayPage {',
      '  constructor(private readonly page: Page) {}',
      '',
      "  readonly payButton = () => this.page.locator('#btn-1001');",
      '}',
      '',
    ].join('\n'),
  );
  fs.writeFileSync(
    path.join(root, DEMO_HEAL),
    [
      "import { expect, test } from '../../src/fixtures';",
      '',
      'const OLD = `<main><button type="button" id="btn-1001" onclick="this.textContent=\'Paid\'">Pay now</button></main>`;',
      '',
      "test.use({ healMode: 'runtime' });",
      '',
      "test('the pay button is found again after a release changes its id', async ({ page, healer }) => {",
      '  await page.setContent(OLD);',
      "  await healer.locate('PayPage.payButton', page.locator('#btn-1001'));",
      "  await page.setContent(OLD.replace('btn-1001', 'btn-7342'));",
      "  await (await healer.locate('PayPage.payButton', page.locator('#btn-1001'))).click();",
      "  await expect(page.getByRole('button', { name: 'Paid' })).toBeVisible();",
      '});',
      '',
    ].join('\n'),
  );
};
const removeHealDemo = () => {
  fs.rmSync(path.join(root, DEMO_HEAL), { force: true });
  fs.rmSync(path.dirname(path.join(root, DEMO_PAGE)), { recursive: true, force: true });
};
const scenes = [
  {
    title: '1 · A run fails',
    command: 'pnpm test:ui tests/journeys/zz-demo-failure.spec.ts --project=chromium',
    before: () =>
      fs.writeFileSync(
        path.join(root, DEMO_SPEC),
        [
          "import { expect, test } from '../../src/fixtures';",
          '',
          "test.use({ targetName: 'saucedemo' });",
          '',
          "test('the catalogue lists seven products', async ({ loginFlow, inventoryPage }) => {",
          "  await loginFlow.loginAs('standard');",
          '  expect(await inventoryPage.cards.count(), "products on the inventory page").toBe(7);',
          '});',
          '',
        ].join('\n'),
      ),
    run: `${FRAMEWORK} cross-env AIQA_HISTORY=ui playwright test tests/journeys/zz-demo-failure.spec.ts --project=chromium --retries=0`,
    after: () => fs.rmSync(path.join(root, DEMO_SPEC), { force: true }),
  },
  {
    title: '2 · Why did it fail? Triage, rules first',
    command: 'pnpm aiqa agents triage --suite ui --limit 1',
    run: 'pnpm -s aiqa agents triage --suite ui --limit 1',
  },
  {
    title: '3 · The failure written up as a bug report',
    command: 'pnpm aiqa agents bug --suite ui --limit 1',
    run: 'pnpm -s aiqa agents bug --suite ui --limit 1',
  },
  {
    title: '4 · A release changes an id: the locator is healed',
    command:
      'pnpm --filter @aiqa/playwright-framework exec playwright test tests/healing/zz-demo-heal.spec.ts',
    before: writeHealDemo,
    // The list reporter alone, so this run is not recorded: the dashboard keeps showing the failure.
    run: `${FRAMEWORK} playwright test tests/healing/zz-demo-heal.spec.ts --project=chromium --reporter=list`,
  },
  {
    title: '5 · The heal as a patch for a person to review',
    command: 'pnpm aiqa agents heal-review',
    run: 'pnpm -s aiqa agents heal-review',
    after: removeHealDemo,
  },
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 720 } });
let n = 0;
for (const scene of scenes) {
  scene.before?.();
  try {
    const output = run(scene.run);
    // Also printed, so a CI log shows what each frame says without downloading the GIF.
    console.log(`::group::${scene.title}\n${output}\n::endgroup::`);
    await page.setContent(terminal(scene.title, scene.command, output));
    await page.screenshot({ path: path.join(out, `${String(++n).padStart(2, '0')}.png`) });
    console.log(`frame ${n}: ${scene.title}`);
  } finally {
    scene.after?.();
  }
}
const dashboard = path.join(root, '.aiqa', 'dashboard', 'index.html');
if (fs.existsSync(dashboard)) {
  await page.goto(`file://${dashboard.replaceAll('\\', '/')}`);
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: path.join(out, `${String(++n).padStart(2, '0')}.png`) });
  console.log(`frame ${n}: the run-history dashboard`);
}
await browser.close();

const ffmpeg = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
if (ffmpeg.status !== 0) {
  console.log(
    `\n${n} frames in ${path.relative(root, out)}. No ffmpeg here, so no GIF: join them elsewhere.`,
  );
} else {
  const gif = path.join(root, 'docs', 'assets', 'demo.gif');
  fs.mkdirSync(path.dirname(gif), { recursive: true });
  const filter =
    'fps=1/5,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer';
  const r = spawnSync(
    'ffmpeg',
    ['-y', '-framerate', '1/5', '-i', path.join(out, '%02d.png'), '-vf', filter, '-loop', '0', gif],
    {
      encoding: 'utf8',
    },
  );
  console.log(
    r.status === 0 ? `\nGIF: ${path.relative(root, gif)}` : `\nffmpeg failed:\n${r.stderr.slice(-500)}`,
  );
}
