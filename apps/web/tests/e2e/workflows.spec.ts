import { expect, test } from '@playwright/test';

// Orchestrated runs (Phase 11, Sprint A3), signed in as the viewer, on the two runs the fixture data
// set writes (tests/fixtures/seed.ts): one story taken to a release note, one a person stopped.

const TAGS = { tag: ['@regression', '@team-platform'] };

test('the list shows each orchestrated run, newest first, and opens one', TAGS, async ({ page }) => {
  await page.goto('/workflows');
  const table = page.getByRole('table', { name: 'Orchestrated runs, newest first' });
  const rows = table.getByRole('row');
  await expect(rows).toHaveCount(3); // header + 2 runs
  await expect(rows.nth(1)).toContainText('From the story "Checkout with two items" to a release note');
  await expect(rows.nth(1)).toContainText('Stopped: a person declined a step');
  await expect(rows.nth(1)).toContainText('2 of 9');
  await expect(rows.nth(2)).toContainText('9 of 9');

  await table.getByRole('link', { name: '21 Nov 2026, 10:00 UTC' }).click();
  await expect(page).toHaveURL('/workflows/story-sort-products-20261121100000');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'From the story "Sort products by price" to a release note',
  );
});

test(
  'a finished run shows every step with its outcome, from requirement to release',
  TAGS,
  async ({ page }) => {
    await page.goto('/workflows/story-sort-products-20261121100000');
    await expect(page.getByRole('region', { name: 'Run summary' })).toContainText('Steps done9 of 9');
    const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await expect(steps).toHaveCount(9);
    await expect(steps.first()).toContainText('Read the requirement');
    await expect(steps.first()).toContainText('2 conditions, 1 question for the product owner.');
    await expect(steps.nth(2)).toContainText('Write the specs');
    await expect(steps.nth(2)).toContainText('needs a person’s yes');
    await expect(steps.last()).toContainText('Decide on the release');
    await expect(steps.last()).toContainText('No-go: tests fail and a product bug is open.');
  },
);

test(
  'the evidence each step wrote is shown as text, markup included, and never runs',
  TAGS,
  async ({ page }) => {
    await page.goto('/workflows/story-sort-products-20261121100000');
    const evidence = page.getByRole('region', { name: 'Evidence' });
    // The story's journey first, then the bug reports.
    await expect(evidence.getByRole('group')).toHaveCount(5);
    await expect(evidence.getByRole('group').first()).toContainText('requirement.md');
    await evidence.getByText('bugs/sort-high-to-low-wrong.md').click();
    await expect(evidence.getByText('<script>window.__xss=3</script>', { exact: false })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  },
);

test(
  'a run a person stopped shows the declined step and the steps it never reached',
  TAGS,
  async ({ page }) => {
    await page.goto('/workflows/story-checkout-20261122090000');
    await expect(page.getByRole('region', { name: 'Run summary' })).toContainText(
      'Stopped: a person declined a step',
    );
    const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await expect(steps.nth(2)).toContainText('Write the specs');
    await expect(steps.nth(2)).toContainText('Declined');
    await expect(steps.nth(3)).toContainText('Not reached');
    await expect(steps.nth(3)).toContainText("Run the story's specs, riskiest first");
  },
);

test(
  'a run that does not exist, or a path that tries to leave the runs folder, is not found',
  TAGS,
  async ({ page }) => {
    for (const path of ['/workflows/no-such-run', '/workflows/..%2F..%2Fpackage.json']) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(404);
      await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible();
    }
  },
);
