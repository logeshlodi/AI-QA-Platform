import { expect, test } from '../../src/fixtures';
import { setDensity } from '../../src/conditions';
import { appScreenshot, enterDemoMode, exitDemoMode } from '../../src/visual';

// Screens compared with a saved picture of how they should look, with the status bar frozen by
// Android's demo mode (src/visual.ts). The pictures were taken on the laptop's emulator
// (aiqa_api34, 1080 x 2400); another device or system image draws differently, so the CI emulator
// job leaves @visual out. `--update-snapshots` takes new pictures after an intended change.

test.describe('How the screens look', { tag: ['@mobile', '@android', '@visual'] }, () => {
  test.beforeEach(async ({ driver }) => {
    await enterDemoMode(driver);
  });
  test.afterEach(async ({ driver }) => {
    await exitDemoMode(driver);
  });

  test('the home screen looks as it did', async ({ screens, driver }) => {
    await screens.home.waitUntilShown();
    expect(await appScreenshot(driver)).toMatchSnapshot('home.png', { maxDiffPixelRatio: 0.01 });
  });

  test('the sign-in form looks as it did', async ({ screens, driver }) => {
    await screens.nav.open('Login');
    await screens.login.waitUntilShown();
    await screens.login.hideKeyboard();
    expect(await appScreenshot(driver)).toMatchSnapshot('login.png', { maxDiffPixelRatio: 0.01 });
  });

  // The same screen at a coarser and a denser density than the emulator's own 420 dpi: each has its
  // own picture, because every glyph is drawn with a different number of pixels. A layout that only
  // breaks at one density (clipped labels, a wrapped button) shows up here.
  for (const density of [320, 560]) {
    test(`the sign-in form at ${density} dpi looks as it did`, async ({ app, screens, driver }) => {
      // Two app restarts (into the density and back out of it): over a minute and a half headless.
      test.slow();
      const restore = await setDensity(driver, density);
      try {
        await app.relaunch();
        await screens.home.waitUntilShown(30_000);
        await screens.nav.open('Login');
        await screens.login.waitUntilShown();
        await screens.login.hideKeyboard();
        // A density change restarts Android's System UI, which drops demo mode: the first pictures
        // showed the real clock and notification icons. Frozen again before the picture.
        await enterDemoMode(driver);
        expect(await appScreenshot(driver)).toMatchSnapshot(`login-${density}dpi.png`, {
          maxDiffPixelRatio: 0.01,
        });
      } finally {
        await restore();
        await app.relaunch();
      }
    });
  }
});
