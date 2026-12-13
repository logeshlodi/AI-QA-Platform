import { checkEscapeCloses } from '@aiqa/ux';
import type { Page } from '@playwright/test';
import { expect, test } from '../../src/fixtures';

// checkEscapeCloses on pages we control, so its result never depends on a demo site's timing.
// The first page copies how SauceDemo's menu (react-burger-menu) opens: its items are drawn at once,
// but the menu counts as open only later (aria-hidden="false"), and the Escape handler is bound only
// after the next paint. An Escape pressed as soon as the items show is ignored, and the menu then
// opens and stays open. Here the gap is stretched to 300 ms, so a check that presses too early fails
// every time rather than now and then.
const menu = (escapeCloses: boolean) => `<main>
  <button id="open" type="button">Open Menu</button>
  <div id="wrap" hidden aria-hidden="true"><nav><a>All Items</a><a>About</a></nav></div>
</main>
<script>
  const wrap = document.getElementById('wrap');
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    wrap.setAttribute('aria-hidden', 'true');
    wrap.hidden = true;
  };
  document.getElementById('open').addEventListener('click', () => {
    wrap.hidden = false;
    setTimeout(() => {
      wrap.setAttribute('aria-hidden', 'false');
      if (${escapeCloses}) requestAnimationFrame(() => setTimeout(() => addEventListener('keydown', onKey)));
    }, 300);
  });
</script>`;

const check = (page: Page) =>
  checkEscapeCloses(
    page,
    () => page.getByRole('button', { name: 'Open Menu' }).click(),
    page.getByText('All Items'),
    'test menu',
  );

const TAGS = { tag: ['@ux', '@regression', '@team-storefront'] };

test.describe('checkEscapeCloses', () => {
  test('waits until a slow menu is open before pressing Escape', TAGS, async ({ page }) => {
    await page.setContent(menu(true));
    expect(await check(page)).toEqual([]);
    await expect(page.getByText('All Items')).toBeHidden();
  });

  test('still reports a menu that Escape does not close', TAGS, async ({ page }) => {
    await page.setContent(menu(false));
    const findings = await check(page);
    expect(findings.map((f) => f.detail)).toEqual(['Escape left the dialog open']);
  });

  test('reports a menu that never opens', TAGS, async ({ page }) => {
    await page.setContent('<main><button type="button">Open Menu</button><p hidden>All Items</p></main>');
    const findings = await check(page);
    expect(findings.map((f) => f.detail)).toEqual(['the dialog did not open']);
  });
});
