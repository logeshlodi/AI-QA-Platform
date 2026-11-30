import { expect, test } from '@playwright/test';

// Whole pages of the web app against Linux baselines, signed in as the viewer on the fixed fixture
// data set (tests/fixtures/seed.ts): every date on these pages comes from that data, in UTC, so a
// page only changes when the app does. The dashboard package compares its components one by one;
// these catch what only shows on a whole page (layout, navigation, spacing between components).
//
// Off unless PW_VISUAL=1: screenshots differ between operating systems, so they run, and their
// baselines are made, only in Playwright's Linux image (CI's "web-visual" job; see apps/web/README.md).

const PAGES: {
  name: string;
  path: string;
  ready: (page: import('@playwright/test').Page) => Promise<void>;
}[] = [
  {
    name: 'overview',
    path: '/',
    ready: (page) => expect(page.getByRole('region', { name: 'Latest run of each suite' })).toBeVisible(),
  },
  {
    name: 'runs',
    path: '/runs',
    ready: (page) => expect(page.getByRole('table', { name: 'All runs' })).toBeVisible(),
  },
  {
    name: 'run',
    path: '/runs/ui-08',
    ready: (page) =>
      expect(page.getByRole('heading', { level: 1 })).toHaveText('ui run, 20 Nov 2026, 09:00 UTC'),
  },
  {
    name: 'trends',
    path: '/trends',
    ready: (page) => expect(page.getByRole('img', { name: /Pass rate, ui suite/ })).toBeVisible(),
  },
  {
    name: 'flaky',
    path: '/flaky',
    ready: (page) => expect(page.getByRole('table', { name: 'Flaky tests, worst first' })).toBeVisible(),
  },
  {
    name: 'heals',
    path: '/heals',
    ready: (page) => expect(page.getByRole('table', { name: 'Heal audit, newest first' })).toBeVisible(),
  },
  {
    name: 'agents',
    path: '/agents',
    ready: (page) => expect(page.getByRole('table', { name: 'Agent runs, newest first' })).toBeVisible(),
  },
];

test.describe('How the pages look', { tag: '@visual' }, () => {
  for (const p of PAGES) {
    test(`the ${p.name} page looks as it did`, async ({ page }) => {
      await page.goto(p.path);
      await p.ready(page);
      await expect(page).toHaveScreenshot(`${p.name}.png`, { fullPage: true });
    });
  }
});
