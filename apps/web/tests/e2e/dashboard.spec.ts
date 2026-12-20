import { expect, test } from '@playwright/test';

// Signed in as the viewer (the sign-in project), on the fixture data set (tests/fixtures/seed.ts).

test('the overview shows the latest run of each suite and the counts that need a look', async ({ page }) => {
  await page.goto('/');
  const tiles = page.getByRole('region', { name: 'Latest run of each suite' });
  await expect(tiles).toContainText('api: pass rate100%0 failed · 0 flaky · 3 tests');
  await expect(tiles).toContainText('ui: pass rate80%1 failed · 1 flaky · 6 tests');
  await expect(tiles).toContainText('Flaky tests1');
  await expect(tiles).toContainText('Heals recorded2');
  await expect(tiles).toContainText('33.3%');
  await expect(page.getByRole('figure')).toContainText('Pass rate, ui suite');
  await expect(page.getByRole('table', { name: 'Latest runs' }).getByRole('row')).toHaveCount(11);
});

test('from the runs list to one run, and its failing test with the error', async ({ page }) => {
  await page.goto('/runs');
  const table = page.getByRole('table', { name: 'All runs' });
  await expect(table.getByRole('row')).toHaveCount(14); // header + 13 runs
  await page
    .getByRole('navigation', { name: 'Suite' })
    .getByRole('link', { name: 'ui', exact: true })
    .click();
  await expect(page).toHaveURL('/runs?suite=ui');
  await expect(page.getByRole('table', { name: 'Runs of the ui suite' }).getByRole('row')).toHaveCount(9);
  await page.getByRole('link', { name: '20 Nov 2026, 09:00 UTC' }).click();
  await expect(page).toHaveURL('/runs/ui-08');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ui run, 20 Nov 2026, 09:00 UTC');
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Runs', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await page.getByText('Failed (1)').click();
  const failed = page
    .getByRole('listitem')
    .filter({ hasText: 'checkout › completes an order with two items' });
  await expect(failed).toContainText('1 retry');
  // eslint-disable-next-line playwright/no-raw-locators -- the failure text is in a <pre>, which has no role
  await expect(failed.locator('pre')).toContainText('Thank you for your order!');
});

test('trends switch between suites', async ({ page }) => {
  await page.goto('/trends');
  await expect(page.getByRole('img', { name: /Pass rate, ui suite/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /Duration, ui suite/ })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Suite' })
    .getByRole('link', { name: 'api', exact: true })
    .click();
  await expect(page.getByRole('figure').first()).toContainText('Latest 100% (22 Nov 08:30)');
  // review-ok: every chart has this toggle; the first chart is the pass-rate one
  await page.getByText('Show as a table').first().click();
  await expect(page.getByRole('figure').first().getByRole('row')).toHaveCount(5);
});

test('KPIs: pass rate by pipeline, run time by suite, failure categories by day, flaky tests', async ({
  page,
}) => {
  await page.goto('/kpis');
  await expect(page.getByRole('region', { name: 'Key numbers' })).toContainText('Runs13');
  // Phase 12, I7: one of the two seeded heal attempts healed and one triage run took 152 s. The chat
  // specs may quarantine a test while this file runs, so the third tile is checked by its label only.
  const bench = page.getByRole('region', { name: 'Benchmarks' });
  await expect(bench).toContainText('Healing success50%1 of 2 heal attempts healed');
  await expect(bench).toContainText('Average triage time152 s1 triage run; model 152 s');
  await expect(bench).toContainText('Flaky reduction since quarantine');
  const pipelines = page.getByRole('table', { name: 'Pass rate by pipeline' });
  // Every second ui run was on Jenkins, the others on GitHub (one of them with the failure); api on Azure.
  await expect(pipelines.getByRole('row', { name: /^Jenkins/ })).toContainText('4100%100%');
  await expect(pipelines.getByRole('row', { name: /^GitHub Actions/ })).toContainText('475%95%');
  await expect(pipelines.getByRole('row', { name: /^Azure DevOps/ })).toContainText('4100%100%');
  await expect(pipelines.getByRole('row', { name: /^Not recorded/ })).toContainText('10%66.7%');
  await expect(page.getByRole('table', { name: 'Run time by suite' }).getByRole('row')).toHaveCount(4);
  const categories = page.getByRole('table', { name: 'Failure categories by day' });
  await expect(categories.getByRole('row', { name: /^2026-11-20/ })).toContainText('1'); // the checkout failure
  await expect(categories.getByRole('columnheader', { name: 'Product' })).toBeVisible();
  await expect(page.getByRole('figure')).toContainText('Flaky outcomes per day');
  // The UX scorecard from the latest Allure merge: one table per surface, one row per area.
  await expect(page.getByText('88% of the UX checks passed outright')).toBeVisible();
  const ui = page.getByRole('table', { name: 'UI: 70% of UX checks passed' });
  await expect(ui.getByRole('row', { name: /^Responsive/ })).toContainText('161060');
  await expect(page.getByRole('table', { name: 'Web app: 100% of UX checks passed' })).toBeVisible();
});

test('release readiness: the go or no-go, and every gate with its result and evidence', async ({ page }) => {
  await page.goto('/kpis');
  await page.getByRole('link', { name: 'release readiness' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Release readiness');
  // The newest ui run has a failed test, so the rules say no-go, whatever else passed.
  await expect(page.getByRole('region', { name: 'No-go' })).toContainText('No-go for this build');
  const gates = page.getByRole('table', { name: 'Gates, as of now' });
  const ui = gates.getByRole('row', { name: /^Suite ui passes/ });
  await expect(ui).toContainText('Fail');
  await expect(ui.getByRole('link', { name: /^run ui-/ })).toBeVisible();
  await expect(gates.getByRole('row', { name: /^Load test meets its SLOs/ })).toContainText('Not measured');
  await expect(gates.getByRole('row', { name: /^Mutation score/ })).toContainText('Not measured');
});

test('products side by side, and one product opens its own runs', async ({ page }) => {
  await page.goto('/kpis');
  await page.getByRole('link', { name: 'products' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Products');
  const table = page.getByRole('table', { name: 'Products in the run history' });
  // The seeded storefront run names its product; every other run names none, so it is the platform's.
  await expect(table.getByRole('row', { name: /^storefront/ })).toBeVisible();
  await expect(table.getByRole('row', { name: /^ai-qa-platform/ })).toBeVisible();
  await table.getByRole('link', { name: 'storefront' }).click();
  await expect(page).toHaveURL(/\/runs\?product=storefront$/);
  // header + the one storefront run
  await expect(
    page.getByRole('table', { name: 'Runs of the storefront product' }).getByRole('row'),
  ).toHaveCount(2);
});

test('flaky tests, heal audit and agent runs come from their own stores', async ({ page }) => {
  await page.goto('/flaky');
  const flaky = page.getByRole('table', { name: 'Flaky tests, worst first' });
  await expect(flaky.getByRole('row')).toHaveCount(2);
  await expect(flaky).toContainText('inventory › sorts by price, low to high');
  await expect(flaky).toContainText('3 of 8');

  await page.getByRole('link', { name: 'Heal audit' }).click();
  const heals = page.getByRole('table', { name: 'Heal audit, newest first' });
  await expect(heals.getByRole('row').nth(1)).toContainText("page.getByRole('button', { name: 'Finish' })");
  await expect(heals.getByRole('row').nth(1)).toContainText('Healed');
  await expect(heals.getByRole('row').nth(2)).toContainText('Not healed');

  await page.getByRole('link', { name: 'Agent runs' }).click();
  const agents = page.getByRole('table', { name: 'Agent runs, newest first' });
  await expect(agents.getByRole('row').filter({ hasText: 'api-tester' })).toContainText(
    'aborted due to timeout',
  );
  await expect(agents.getByRole('row').filter({ hasText: 'triage' })).toContainText('Model');
});

test('an unknown run is a 404 page with a way back', async ({ page }) => {
  const response = await page.goto('/runs/no-such-run');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'All runs' })).toBeVisible();
});
