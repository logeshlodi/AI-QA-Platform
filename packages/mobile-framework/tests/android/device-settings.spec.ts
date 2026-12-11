import { expect, onGrid, test } from '../../src/fixtures';
import { isBatterySaver, isDarkMode, setBatterySaver, setDarkMode, setFontScale } from '../../src/conditions';

// Settings a user changes on their own phone: the largest font, dark theme, battery saver, and
// text copied in another app. The app must stay usable under each. Each test puts the setting back.

test.describe(
  'The app with the user’s own device settings',
  { tag: ['@mobile', '@android', '@regression', '@team-mobile'] },
  () => {
    // These change the device through adb shell, which the cloud grids do not allow.
    test.skip(onGrid(), 'Needs adb shell: emulator and local devices only.');

    test('with the largest font size, signing in still works', async ({ app, screens, driver }) => {
      const restore = await setFontScale(driver, 1.3);
      try {
        // A running app picks the new size up on its next start.
        await app.relaunch();
        await screens.home.waitUntilShown(30_000);
        await screens.nav.open('Login');
        await screens.login.waitUntilShown();
        await screens.login.fill('qa@example.com', 'correct-horse');
        await screens.login.submitLogin();
        await screens.alert.waitUntilShown();
        expect(await screens.alert.message()).toBe('You are logged in!');
        await screens.alert.tap('OK');
      } finally {
        await restore();
        await app.relaunch();
      }
    });

    test('in dark theme every tab is still reachable', async ({ app, screens, driver }) => {
      const restore = await setDarkMode(driver, true);
      try {
        await expect.poll(() => isDarkMode(driver), { message: 'dark theme on' }).toBe(true);
        await app.relaunch();
        await screens.home.waitUntilShown(30_000);
        for (const [tab, screen] of Object.entries({ Login: screens.login, Forms: screens.forms })) {
          await screens.nav.open(tab as 'Login' | 'Forms');
          await expect.poll(() => screen.isShown(), { message: `the ${tab} screen` }).toBe(true);
        }
      } finally {
        await restore();
      }
    });

    test('with battery saver on, the form still answers every change', async ({ screens, driver }) => {
      const restore = await setBatterySaver(driver, true);
      try {
        await expect.poll(() => isBatterySaver(driver), { message: 'battery saver on' }).toBe(true);
        await screens.nav.open('Forms');
        await screens.forms.waitUntilShown();
        await screens.forms.type('saving battery');
        expect(await screens.forms.echoedText()).toBe('saving battery');
        await screens.forms.toggleSwitch();
        await expect.poll(() => screens.forms.isSwitchOn()).toBe(true);
      } finally {
        await restore();
      }
    });

    test('text copied elsewhere can be pasted into the form', async ({ app, screens, driver }) => {
      // The form is opened before anything is copied. Android lets only the app in front write the
      // clipboard, so Appium brings its helper app forward for a moment, and Android 13+ then shows
      // its own "copied" panel over the bottom of the screen for a few seconds. On 8 to 10 Dec the
      // Forms tab, at the bottom, was tapped in that window and the tap never reached the app. With
      // the form already open, coming back to the app needs no tap at all.
      await screens.nav.open('Forms');
      await screens.forms.waitUntilShown();
      await driver.setClipboard(Buffer.from('copied from another app').toString('base64'), 'plaintext');
      await app.activate();
      await screens.forms.waitUntilShown(30_000);
      await screens.forms.clearInput();
      await screens.forms.paste();
      await expect.poll(() => screens.forms.echoedText()).toBe('copied from another app');
    });
  },
);
