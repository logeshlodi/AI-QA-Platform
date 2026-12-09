import { APPS } from '../../src/apps';
import { expect, test } from '../../src/fixtures';
import {
  batteryWhile,
  coldStart,
  cpuWhile,
  framesWhile,
  memoryGrowth,
  memoryPssKb,
} from '../../src/performance';

// Android's own numbers for the demo app. The budgets are wide because an emulator is slower and
// noisier than a phone: they catch a large regression. Every reading also goes into the run
// history as a `metric`, so `aiqa perf` compares it with its usual level and flags a drift long
// before it reaches the budget.

const demo = APPS.demo;

test.describe('Performance of the demo app', { tag: ['@mobile', '@android', '@performance'] }, () => {
  test('a cold start reaches the first frame within 8 s', async ({ driver }, testInfo) => {
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await coldStart(driver, demo.appPackage, demo.appActivity));
    const times = runs.map((r) => r.totalTimeMs).sort((a, b) => a - b);
    const median = times[1]!;
    testInfo.annotations.push(
      { type: 'cold start (median of 3)', description: `${median} ms; all: ${times.join(', ')} ms` },
      { type: 'metric', description: `mobile_cold_start_ms=${median}` },
    );
    expect(runs.every((r) => !r.launchState || r.launchState === 'COLD')).toBe(true);
    expect(median).toBeLessThan(8_000);
  });

  test('the app uses under 400 MB of memory after visiting every tab', async ({
    screens,
    driver,
  }, testInfo) => {
    for (const tab of ['Webview', 'Login', 'Forms', 'Swipe', 'Drag', 'Home'] as const)
      await screens.nav.open(tab);
    const pssKb = await memoryPssKb(driver, demo.appPackage);
    testInfo.annotations.push(
      { type: 'memory (TOTAL PSS)', description: `${Math.round(pssKb / 1024)} MB` },
      { type: 'metric', description: `mobile_memory_pss_mb=${Math.round(pssKb / 1024)}` },
    );
    expect(pssKb).toBeLessThan(400 * 1024);
  });

  test('swiping the carousel keeps the app under two CPU cores', async ({ screens, driver }, testInfo) => {
    // Four swipes, each waiting for the carousel to settle: 45 s to 1.6 min on the headless
    // emulator (8 Dec), too close to the 90 s limit.
    test.slow();
    await screens.nav.open('Swipe');
    await screens.swipe.waitUntilShown();
    const cpu = await cpuWhile(driver, demo.appPackage, async () => {
      for (const direction of ['left', 'left', 'right', 'right'] as const)
        await screens.swipe.swipeCarousel(direction);
    });
    testInfo.annotations.push(
      { type: 'CPU (average while swiping, % of one core)', description: `${cpu}%` },
      { type: 'metric', description: `mobile_swipe_cpu_pct=${cpu}` },
    );
    expect(cpu).toBeLessThan(200);
  });

  // The emulator in CI and on the laptop runs headless on the software renderer, which misses the
  // frame deadline on every frame (100 % janky, seen on the laptop): the share is recorded on every
  // run, and judged against a budget only where one is given for a device with a GPU (AIQA_MOBILE_JANK_BUDGET,
  // e.g. 20 on a phone).
  test('swiping the carousel draws frames, and how smoothly is recorded', async ({
    screens,
    driver,
  }, testInfo) => {
    // Four swipes, each waiting for the carousel to settle: 45 s to 1.6 min on the headless
    // emulator (8 Dec), too close to the 90 s limit.
    test.slow();
    await screens.nav.open('Swipe');
    await screens.swipe.waitUntilShown();
    const frames = await framesWhile(driver, demo.appPackage, async () => {
      for (const direction of ['left', 'left', 'right', 'right'] as const)
        await screens.swipe.swipeCarousel(direction);
    });
    testInfo.annotations.push(
      {
        type: 'frames (gfxinfo)',
        description: `${frames.totalFrames} drawn, ${frames.jankyPercent}% janky, 90th percentile ${frames.p90Ms ?? '?'} ms`,
      },
      { type: 'metric', description: `mobile_swipe_janky_pct=${frames.jankyPercent}` },
    );
    expect(frames.totalFrames, 'frames drawn while swiping').toBeGreaterThan(0);
    // Unset, the budget is 100 %: nothing to judge on the software renderer.
    const budget = Number(process.env.AIQA_MOBILE_JANK_BUDGET) || 100;
    expect(frames.jankyPercent, 'janky frames, %').toBeLessThanOrEqual(budget);
  });

  test('memory settles over a long session instead of growing with every round', async ({
    screens,
    driver,
  }, testInfo) => {
    const samples: number[] = [];
    // The first round loads every screen once; growth is measured from there.
    for (let round = 0; round < 6; round++) {
      for (const tab of ['Login', 'Forms', 'Swipe', 'Drag', 'Home'] as const) await screens.nav.open(tab);
      samples.push(await memoryPssKb(driver, demo.appPackage));
    }
    const growth = memoryGrowth(samples);
    testInfo.annotations.push(
      { type: 'memory per round (MB)', description: samples.map((kb) => Math.round(kb / 1024)).join(', ') },
      { type: 'metric', description: `mobile_session_memory_growth_pct=${Math.round(growth * 100)}` },
    );
    // A leak that keeps every visited screen grows with each round; garbage collection keeps a
    // healthy app within a few percent of where it started.
    expect(growth).toBeLessThan(0.25);
  });

  test('a few minutes of use costs the battery little', async ({ screens, driver }, testInfo) => {
    test.slow(); // every tab twice and the carousel, with the battery reported unplugged
    const mAh = await batteryWhile(driver, demo.appPackage, async () => {
      for (let round = 0; round < 2; round++)
        for (const tab of ['Login', 'Forms', 'Swipe', 'Drag', 'Home'] as const) await screens.nav.open(tab);
      await screens.nav.open('Swipe');
      await screens.swipe.waitUntilShown();
      for (const direction of ['left', 'right'] as const) await screens.swipe.swipeCarousel(direction);
    });
    testInfo.annotations.push(
      { type: 'battery (estimated)', description: `${mAh} mAh` },
      { type: 'metric', description: `mobile_session_battery_mah=${mAh}` },
    );
    // The emulator's power profile is a model (1000 mAh battery, CPU drawing nothing), so the budget
    // is loose: it catches an app that keeps the device busy, and the history shows the trend.
    expect(mAh).toBeLessThan(5);
  });
});
