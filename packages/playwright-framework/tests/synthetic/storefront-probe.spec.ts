// Synthetic monitoring: a shopper's short journey run on a schedule against the live site, with a
// time budget per step.
import { writeFile } from 'node:fs/promises';
import { expect, test } from '../../src/fixtures';

test.use({ targetName: 'saucedemo' });

// Synthetic monitoring: the same short journey a real shopper takes, run on a schedule against the
// live site (.github/workflows/synthetic.yml), with a time budget per step. A failed run means the
// site is down or slow for shoppers now, not that a change broke a test.

/** Generous for a shared CI runner far from the site; a step over its budget fails the probe. */
const BUDGET_MS = { 'log in': 8_000, 'fill the cart and reach the overview': 10_000 } as const;

test.describe('Synthetic probe: SauceDemo storefront', { tag: '@synthetic' }, () => {
  test('a shopper logs in and reaches the order overview within the time budgets', async ({
    loginFlow,
    checkoutFlow,
    checkoutPage,
  }, testInfo) => {
    const took: Record<string, number> = {};
    const step = async (name: keyof typeof BUDGET_MS, body: () => Promise<void>) => {
      const started = performance.now();
      await test.step(name, body);
      took[name] = Math.round(performance.now() - started);
    };

    await step('log in', () => loginFlow.loginAs('standard'));
    await step('fill the cart and reach the overview', async () => {
      await checkoutFlow.toOverview(['Sauce Labs Backpack']);
      await expect(checkoutPage.subtotal).toHaveText('Item total: $29.99');
    });

    // The timings go with the report, so a slow week shows before a budget is crossed.
    const file = testInfo.outputPath('timings.json');
    await writeFile(file, JSON.stringify(took, null, 2));
    await testInfo.attach('timings.json', { path: file, contentType: 'application/json' });
    for (const [name, ms] of Object.entries(took))
      expect.soft(ms, `${name} took ${ms} ms`).toBeLessThanOrEqual(BUDGET_MS[name as keyof typeof BUDGET_MS]);
  });
});
