import { seededFaker } from '@aiqa/test-data-engine';
import { MonkeyTargets } from '../../src/components/monkey-targets.component';
import { expect, test } from '../../src/fixtures';

// A seeded random walk: the same seed presses the same things in the same order, so a failure can be
// replayed with AIQA_SEED=<seed>. It looks for what scripted journeys miss: uncaught page errors and
// pages that render without the shop's frame.
const seed = Number(process.env.AIQA_SEED ?? 7);
const STEPS = 40;

test.use({ targetName: 'saucedemo' });

test.describe('Exploratory monkey', { tag: ['@regression', '@team-storefront'] }, () => {
  // One browser is enough for a random walk; the scripted journeys cover the other two.
  test.skip(({ browserName }) => browserName !== 'chromium', 'the walk runs on Chromium only');

  test('a seeded random walk raises no page errors', async ({ page, loginFlow }, testInfo) => {
    test.setTimeout(120_000);
    testInfo.annotations.push({ type: 'seed', description: String(seed) });
    const faker = seededFaker(seed);
    const targets = new MonkeyTargets(page);
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const steps: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });

    await loginFlow.loginAs('standard');

    for (let step = 1; step <= STEPS; step += 1) {
      const fields = await targets.textFields.count();
      if (fields > 0 && faker.datatype.boolean({ probability: 0.3 })) {
        const field = targets.textFields.nth(faker.number.int({ max: fields - 1 }));
        await field.fill(faker.string.sample({ min: 0, max: 20 }));
        steps.push(`${step}: typed into a field on ${new URL(page.url()).pathname}`);
      }
      const count = await targets.clickables.count();
      expect(count, `step ${step} found something to press on ${page.url()}`).toBeGreaterThan(0);
      const target = targets.clickables.nth(faker.number.int({ max: count - 1 }));
      const label = (await target.textContent())?.trim() || (await target.getAttribute('id')) || 'unnamed';
      // An overlay such as the open side menu can cover the chosen element; that is a missed press,
      // not a fault, so it is logged and the walk goes on.
      const pressed = await target.click({ timeout: 5_000 }).then(
        () => true,
        () => false,
      );
      steps.push(
        `${step}: ${pressed ? 'pressed' : 'could not press'} "${label}" on ${new URL(page.url()).pathname}`,
      );
      await expect(targets.landmark, `the page after step ${step} still shows the shop`).toBeVisible();
    }

    // Console errors are attached for reading, not asserted: the demo site's own third-party scripts
    // log errors we cannot fix, while an uncaught page error is a fault in the page itself.
    await testInfo.attach('monkey-walk.txt', {
      body: [`seed ${seed}`, ...steps, '', 'console errors:', ...consoleErrors].join('\n'),
      contentType: 'text/plain',
    });
    expect(pageErrors, `uncaught page errors (replay with AIQA_SEED=${seed})`).toEqual([]);
  });
});
