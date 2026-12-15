import { expect, onGrid, test } from '../../src/fixtures';
import { enrollFingerprint, touchSensor } from '../../src/conditions';

// Phone features the app meets through Android: a fingerprint instead of a password, a one-time
// code arriving by SMS, and web links. Each uses the emulator's own controls (its virtual
// fingerprint sensor and SMS console), so these run on the emulator only.
//
// Not covered here, on purpose: the camera and QR codes. The demo app has no screen that uses the
// camera (it only asks for the permission, which permissions.spec.ts covers), so there is nothing of
// the app's to point a scanned code at.

const ENROLLED = 1;
const STRANGER = 2;

test.describe(
  'The app with the phone’s own features',
  { tag: ['@mobile', '@android', '@regression', '@team-mobile'] },
  () => {
    test.skip(onGrid(), 'Uses the emulator console (fingerprint sensor, SMS): emulator only.');

    test.describe('signing in with a fingerprint', () => {
      // Enrolment walks through Settings and needs a PIN, which is cleared again afterwards.
      test.slow();

      test('the enrolled finger signs in, and a stranger’s finger does not', async ({
        app,
        screens,
        system,
        driver,
      }, testInfo) => {
        const removeFingerprint = await enrollFingerprint(driver, system.fingerprintSetup, ENROLLED);
        try {
          // The app looks for a fingerprint when the sign-in screen is drawn: start it afresh.
          await app.relaunch();
          await screens.home.waitUntilShown(30_000);
          await screens.nav.open('Login');
          await screens.login.waitUntilShown();
          await expect
            .poll(() => screens.login.hasBiometricButton(), { message: 'the fingerprint button' })
            .toBe(true);

          await screens.login.signInWithFingerprint();
          await system.biometricPrompt.waitUntilShown();
          expect(await system.biometricPrompt.title()).toBe('Login with Fingerprint');

          await test.step('a finger that was never enrolled does not sign in', async () => {
            await touchSensor(driver, STRANGER);
            // Wait until the sensor has actually read the stranger's finger. The old check looked
            // at the prompt a few milliseconds after the touch, before the sensor had reacted, and
            // the enrolled finger followed a tenth of a second later. On the runs that failed with
            // "No alert appeared", the screen at the moment of failure had neither the prompt nor
            // an alert: the prompt had closed without a success, which the app (it only reacts to
            // a success) answers with nothing. The refused stranger is the likely cause, and on
            // the runs that passed the sensor probably read only the second touch, so the stranger
            // was never tested at all.
            await expect
              .poll(
                async () =>
                  !(await system.biometricPrompt.isShown()) ||
                  (await system.biometricPrompt.saysNotRecognized()),
                { message: 'the prompt to refuse the stranger’s finger', timeout: 10_000 },
              )
              .toBe(true);
            expect(await screens.alert.isShown()).toBe(false);
          });

          await test.step('the enrolled finger signs in', async () => {
            // Whether the prompt stays open after a refused finger is Android's choice, not the
            // app's, so a closed prompt is opened again rather than treated as a failure.
            if (!(await system.biometricPrompt.isShown())) {
              await screens.login.signInWithFingerprint();
              await system.biometricPrompt.waitUntilShown();
            }
            await touchSensor(driver, ENROLLED);
            await screens.alert.waitUntilShown(15_000);
            expect(await screens.alert.message()).toBe('You are logged in through Fingerprint!');
            await screens.alert.tap('OK');
          });
        } catch (error) {
          // The fixture's screenshot is taken after the finally below has removed the fingerprint,
          // which closes any fingerprint prompt still open. On some runs the enrolled finger gets no
          // alert, and that later picture (the sign-in form, nothing else) cannot say whether the
          // prompt was still waiting, showed an error, or had gone. These are taken before cleanup.
          await testInfo.attach('screen-before-cleanup.png', {
            body: Buffer.from(await driver.takeScreenshot(), 'base64'),
            contentType: 'image/png',
          });
          await testInfo.attach('page-source-before-cleanup.xml', {
            body: await driver.getPageSource(),
            contentType: 'application/xml',
          });
          // The fixture keeps only the last 400 logcat lines, and Appium's own lines push the
          // fingerprint service's out. These are the lines that say why a prompt closed.
          const logcat = (await driver.getLogs('logcat')) as { level: string; message: string }[];
          await testInfo.attach('logcat-fingerprint.txt', {
            body: logcat
              .filter((e) =>
                /biometric|fingerprint|AuthSession|AuthController|ReactNativeJS/i.test(e.message),
              )
              .slice(-300)
              .map((e) => `${e.level} ${e.message}`)
              .join('\n'),
            contentType: 'text/plain',
          });
          throw error;
        } finally {
          await removeFingerprint();
        }
      });

      test('without a fingerprint on the phone, sign-in offers no fingerprint button', async ({
        screens,
      }) => {
        await screens.nav.open('Login');
        await screens.login.waitUntilShown();
        expect(await screens.login.hasBiometricButton()).toBe(false);
      });
    });

    test('a one-time code sent by SMS can be read from the notification and typed into the app', async ({
      screens,
      system,
      driver,
    }) => {
      // A code made for this run, so an older message in the shade cannot pass the test.
      const code = String(100_000 + Math.floor(Math.random() * 900_000));
      await driver.execute('mobile: sendSms', {
        phoneNumber: '5551234',
        message: `Your AIQA code is ${code}`,
      });
      await system.notifications.open();
      let shown = '';
      try {
        shown = await system.notifications.textContaining(code);
      } finally {
        await system.notifications.close();
      }
      const read = /\b(\d{6})\b/.exec(shown)?.[1];
      expect(read, 'the code in the notification').toBe(code);

      await screens.nav.open('Forms');
      await screens.forms.waitUntilShown();
      await screens.forms.type(read!);
      expect(await screens.forms.echoedText()).toBe(code);
    });

    test('a web address of the app’s site opens in the browser, because the app claims no web links', async ({
      app,
      driver,
    }) => {
      // The app declares only its own wdio:// scheme (deeplinks.spec.ts); `pm get-app-links` lists
      // no verified https domains for it, so Android must not route a web link into the app.
      const links = String(
        await driver.execute('mobile: shell', {
          command: 'pm',
          args: ['get-app-links', app.spec.appPackage],
        }),
      );
      expect(links.trim()).toBe('');
      try {
        await driver.execute('mobile: shell', {
          command: 'am',
          args: ['start', '-a', 'android.intent.action.VIEW', '-d', 'https://webdriver.io/'],
        });
        await expect
          .poll(() => driver.getCurrentPackage(), { timeout: 20_000 })
          .not.toBe(app.spec.appPackage);
      } finally {
        await app.activate();
      }
    });
  },
);
