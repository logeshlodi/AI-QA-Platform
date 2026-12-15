import { APP_STATE, expect, onGrid, test } from '../../src/fixtures';
import {
  displayRotation,
  goOffline,
  hasProcess,
  isOnline,
  killInBackground,
  screenNow,
  SCREENS,
  setNetworkProfile,
  setRotation,
  setScreen,
  trimMemory,
  webviewPages,
} from '../../src/conditions';

// The app under the conditions of a phone in a user's hand: a slow network, a small phone and a
// tablet screen, Android short of memory, and Android killing the app while it is in the background.
// Each test puts the emulator back as it found it (src/conditions.ts returns the way back).

test.describe(
  'The app on a slow network, other screens, and short of memory',
  { tag: ['@mobile', '@android', '@regression', '@team-mobile'] },
  () => {
    // Every test here changes the device through adb shell, which the cloud grids do not allow.
    test.skip(onGrid(), 'Needs adb shell: emulator and local devices only.');

    for (const [profile, label] of [
      ['edge', 'an EDGE'],
      ['umts', 'a 3G'],
    ] as const)
      test(`on ${label} connection the web page inside the app still loads`, async ({ screens, driver }) => {
        test.slow(); // EDGE about 118 kbit/s, 3G about 384: the page takes tens of seconds
        const restore = await setNetworkProfile(driver, profile);
        try {
          await screens.nav.open('Webview');
          // The page is read from the webview's own DevTools socket, not through Chromedriver. On a
          // slow link Chromedriver held each command until the whole page had loaded, and on some runs
          // that took longer than Appium waits for it, so every try ended in a four-minute timeout
          // (15 Dec). The page's own title shows that the page itself arrived; before it does, the
          // webview reports the address in its place. Chromedriver in the webview is covered at full
          // speed by webview.spec.ts.
          await expect
            .poll(
              async () =>
                (await webviewPages(driver)).map((page) => `${page.url} | ${page.title}`).join('\n') ||
                'no page in the webview yet',
              {
                message: "the webdriver.io page, with its own title, in the app's webview",
                intervals: [2_000, 5_000],
                timeout: 240_000,
              },
            )
            .toMatch(/webdriver\.io.* \| .*WebdriverIO/);
        } finally {
          await restore();
        }
      });

    test('offline, the web tab says the page could not load, instead of showing a blank screen', async ({
      screens,
      driver,
    }) => {
      const restore = await goOffline(driver);
      try {
        await screens.nav.open('Webview');
        await expect.poll(() => screens.webview.isErrorShown(), { timeout: 30_000 }).toBe(true);
        expect(await screens.webview.errorDescription()).toContain('ERR_INTERNET_DISCONNECTED');
      } finally {
        await restore();
      }
    });

    test('typing in the form carries on while the connection drops and comes back', async ({
      screens,
      driver,
    }) => {
      await screens.nav.open('Forms');
      await screens.forms.waitUntilShown();
      await screens.forms.type('written ');
      const restore = await goOffline(driver);
      try {
        await screens.forms.type('written offline');
        expect(await screens.forms.echoedText()).toBe('written offline');
      } finally {
        await restore();
      }
      await expect
        .poll(() => isOnline(driver), { message: 'the connection back', timeout: 30_000 })
        .toBe(true);
      expect(await screens.forms.echoedText()).toBe('written offline');
    });

    test('turning the phone sideways keeps the app upright, as it declares, and keeps what was typed', async ({
      screens,
      driver,
    }) => {
      await screens.nav.open('Forms');
      await screens.forms.waitUntilShown();
      await screens.forms.type('before turning');
      // The app's manifest locks its activity to portrait (screenOrientation=1, checked with aapt2).
      const restore = await setRotation(driver, 1);
      try {
        await expect.poll(() => displayRotation(driver), { message: 'the display stays upright' }).toBe(0);
        expect(await screens.forms.echoedText()).toBe('before turning');
        await screens.nav.open('Login');
        await screens.login.waitUntilShown();
      } finally {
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
          // A new screen size makes React Native rebuild the app's view (logcat shows its root
          // view torn down and "Running main" again), and the rebuilt app starts on Home. The
          // Home check above can pass on the old view, so a tap made before the rebuild is lost
          // and the tab never opens. The tab is tapped again until its screen shows: a tab that
          // cannot be reached still fails after 30 seconds.
          for (const [tab, screen] of Object.entries(tabs)) {
            await expect
              .poll(
                async () => {
                  await screens.nav.open(tab as keyof typeof tabs).catch(() => undefined);
                  return screen.isShown();
                },
                { message: `the ${tab} screen`, intervals: [1_000, 2_000, 5_000], timeout: 30_000 },
              )
              .toBe(true);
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
