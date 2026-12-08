import { APP_STATE, expect, onGrid, test } from '../../src/fixtures';
import {
  hasProcess,
  killInBackground,
  screenNow,
  SCREENS,
  setNetworkProfile,
  setScreen,
  trimMemory,
} from '../../src/conditions';

// The app under the conditions of a phone in a user's hand: a slow network, a small phone and a
// tablet screen, Android short of memory, and Android killing the app while it is in the background.
// Each test puts the emulator back as it found it (src/conditions.ts returns the way back).

const WEBVIEW = /^WEBVIEW_/;

test.describe(
  'The app on a slow network, other screens, and short of memory',
  { tag: ['@mobile', '@android', '@regression', '@team-mobile'] },
  () => {
    // Every test here changes the device through adb shell, which the cloud grids do not allow.
    test.skip(onGrid(), 'Needs adb shell: emulator and local devices only.');

    test('on an EDGE connection the web page inside the app still loads', async ({ screens, driver }) => {
      test.slow(); // about 118 kbit/s: the page takes tens of seconds
      const restore = await setNetworkProfile(driver, 'edge');
      try {
        await screens.nav.open('Webview');
        await expect
          .poll(async () => (await driver.getContexts()).map(String).some((c) => WEBVIEW.test(c)), {
            message: 'a WEBVIEW context for the page',
            timeout: 120_000,
          })
          .toBe(true);
        await expect(async () => {
          const webview = (await driver.getContexts()).map(String).find((c) => WEBVIEW.test(c));
          await driver.switchContext(webview!);
          expect(await driver.getUrl()).toContain('webdriver.io');
        }).toPass({ intervals: [2_000, 5_000], timeout: 120_000 });
      } finally {
        await driver.switchContext('NATIVE_APP');
        await restore();
      }
    });

    for (const [name, shape] of Object.entries(SCREENS)) {
      test(`on a ${name === 'tablet' ? 'tablet' : 'small phone'} screen every tab is still reachable`, async ({
        screens,
        driver,
      }) => {
        const restore = await setScreen(driver, shape);
        try {
          await expect.poll(() => screenNow(driver)).toMatchObject(shape);
          await screens.home.waitUntilShown(30_000);
          const tabs = {
            Login: screens.login,
            Forms: screens.forms,
            Swipe: screens.swipe,
            Drag: screens.drag,
          };
          for (const [tab, screen] of Object.entries(tabs)) {
            await screens.nav.open(tab as keyof typeof tabs);
            await expect.poll(() => screen.isShown(), { message: `the ${tab} screen` }).toBe(true);
          }
        } finally {
          await restore();
        }
      });
    }

    test('what was typed survives Android asking the app to free memory', async ({
      app,
      screens,
      driver,
    }) => {
      await screens.nav.open('Forms');
      await screens.forms.waitUntilShown();
      await screens.forms.type('kept under memory pressure');

      await trimMemory(driver, app.spec.appPackage, 'RUNNING_CRITICAL');

      expect(await app.state()).toBe(APP_STATE.foreground);
      expect(await screens.forms.echoedText()).toBe('kept under memory pressure');
    });

    test('after Android kills the app in the background, opening it again brings back a working app', async ({
      app,
      screens,
      driver,
    }) => {
      await killInBackground(driver, app.spec.appPackage);
      await expect
        .poll(() => hasProcess(driver, app.spec.appPackage), { message: 'the process gone' })
        .toBe(false);

      await app.activate();
      await expect.poll(() => app.state()).toBe(APP_STATE.foreground);
      await screens.home.waitUntilShown(30_000);
      await screens.nav.open('Forms');
      await screens.forms.waitUntilShown();
    });
  },
);
