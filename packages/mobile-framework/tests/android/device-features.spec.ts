import { expect, onGrid, test } from '../../src/fixtures';
import { enrollFingerprint, fingerprintLog, touchSensor } from '../../src/conditions';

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
        // What the test saw, in order, so a failure says which path it took.
        const seen: string[] = [];
        const note = async (what: string) => {
          const prompt = (await system.biometricPrompt.isShown()) ? 'prompt open' : 'no prompt';
          const alert = (await screens.alert.isShown()) ? 'alert' : 'no alert';
          seen.push(`${new Date().toISOString().slice(11, 23)} ${what}: ${prompt}, ${alert}`);
        };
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
            // Wait until the sensor has actually read the stranger's finger: the prompt says so, or
            // closes. Checked a few milliseconds after the touch, it had not reacted yet.
            await expect
              .poll(
                async () =>
                  !(await system.biometricPrompt.isShown()) ||
                  (await system.biometricPrompt.saysNotRecognized()),
                { message: 'the prompt to refuse the stranger’s finger', timeout: 10_000 },
              )
              .toBe(true);
            await note('stranger refused');
            expect(await screens.alert.isShown()).toBe(false);
          });

          await test.step('the enrolled finger signs in', async () => {
            // A prompt that has refused a finger is not reused. Whether Android keeps it open after
            // a refusal is its own choice, and on 15 Dec the enrolled finger got no alert after a
            // refusal on two tries in a row. Cancelling it (the app answers a cancel with nothing)
            // and asking for a fresh one gives the enrolled finger the same start every time.
            if (await system.biometricPrompt.isShown()) {
              await system.biometricPrompt.cancel();
              await driver.waitUntil(async () => !(await system.biometricPrompt.isShown()), {
                timeout: 10_000,
                timeoutMsg: 'The cancelled fingerprint prompt did not close',
              });
            }
            expect(await screens.alert.isShown()).toBe(false);
            await screens.login.signInWithFingerprint();
            await system.biometricPrompt.waitUntilShown();
            await note('fresh prompt');
            await touchSensor(driver, ENROLLED);
            await screens.alert.waitUntilShown(15_000);
            expect(await screens.alert.message()).toBe('You are logged in through Fingerprint!');
            await screens.alert.tap('OK');
          });
        } catch (error) {
          // The fixture's screenshot is taken after the finally below has removed the fingerprint,
          // which closes any fingerprint prompt still open, so these are taken before cleanup.
          await testInfo.attach('screen-before-cleanup.png', {
            body: Buffer.from(await driver.takeScreenshot(), 'base64'),
            contentType: 'image/png',
          });
          await testInfo.attach('page-source-before-cleanup.xml', {
            body: await driver.getPageSource(),
            contentType: 'application/xml',
          });
          // The report's attachments are not always within reach, but the run's log is, so the
          // error itself carries what the screen showed and what the fingerprint service logged.
          const onScreen = await driver
            .$$('android=new UiSelector().packageName("com.android.systemui")')
            .map((view) => view.getText().catch(() => ''));
          const details = [
            `What the test saw: ${seen.join(' | ') || 'nothing before the failure'}`,
            `System UI text now: ${onScreen.filter(Boolean).join(' | ') || 'none'}`,
            'Fingerprint log:',
            ...(await fingerprintLog(driver)),
          ].join('\n');
          await testInfo.attach('fingerprint-diagnosis.txt', {
            body: details,
            contentType: 'text/plain',
          });
          const message = error instanceof Error ? error.message : String(error);
          throw new Error(`${message}\n${details}`, { cause: error });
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

      // Coming back from the shade, the app resumes (logcat: React Native's onHostResume), and a tap
      // on the tab bar made while it resumes can be lost: twice on 15 Dec the Forms tab was tapped
      // and its screen never showed, with the shade already closed. The tab is tapped again until
      // its screen shows, the same way the small-screen test does; a tab that cannot be reached
      // still fails after 30 seconds.
      await expect
        .poll(
          async () => {
            await screens.nav.open('Forms').catch(() => undefined);
            return screens.forms.isShown();
          },
          { message: 'the Forms screen', intervals: [1_000, 2_000, 5_000], timeout: 30_000 },
        )
        .toBe(true);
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
