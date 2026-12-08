import { APPS } from '../../src/apps';
import { expect, test } from '../../src/fixtures';
import { coldStart, framesWhile, memoryGrowth, memoryPssKb, peakCpuWhile } from '../../src/performance';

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
    await screens.nav.open('Swipe');
    await screens.swipe.waitUntilShown();
    const peak = await peakCpuWhile(driver, demo.appPackage, async () => {
      for (const direction of ['left', 'left', 'right', 'right'] as const)
        await screens.swipe.swipeCarousel(direction);
    });
    testInfo.annotations.push(
      { type: 'CPU (peak, % of one core)', description: `${peak}%` },
      { type: 'metric', description: `mobile_swipe_cpu_peak_pct=${peak}` },
    );
    expect(peak).toBeLessThan(200);
  });

  test('swiping the carousel draws frames, most of them on time', async ({ screens, driver }, testInfo) => {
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
    expect(frames.totalFrames).toBeGreaterThan(0);
    // A headless emulator on the software renderer misses many deadlines that a phone would make;
    // the budget catches an app that stutters on nearly every frame, and the history shows a drift.
    expect(frames.jankyPercent).toBeLessThan(80);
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
});
