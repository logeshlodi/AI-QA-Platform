// Playwright configuration for the mobile suites: native Android apps through Appium, with
// Playwright's runner and reports.
import { consoleReporter, historyReporter } from '@aiqa/reporting-engine';
import { defineConfig } from '@playwright/test';
import { loadEnv } from '@aiqa/shared';
import type { AppName } from './src/apps';
import { mobileConfig } from './src/config';
import type { Platform } from './src/fixtures';

const env = loadEnv();
const pool = mobileConfig().devices;

/**
 * Native apps through Appium, run by Playwright's runner: fixtures, retries, reports and the run
 * history are the same as for every other suite. No browser is launched.
 */
export default defineConfig<object, { platform: Platform; appName: AppName }>({
  testDir: './tests',
  testIgnore: /unit\//,
  // One session per device, and tests on a device run one at a time: one worker per device in the
  // AIQA_ANDROID_UDIDS pool (pnpm mobile emulator --count 2 boots two), otherwise one.
  workers: Math.max(1, pool.length),
  fullyParallel: false,
  forbidOnly: env.CI,
  retries: env.CI ? 1 : 0,
  // When the device is unusable every test fails the same way, each after its full timeout and a
  // retry: over an hour for nothing. In CI, stop after 10 failures instead.
  maxFailures: env.CI ? 10 : 0,
  // CI boots the emulator headless on the software renderer (no desktop in a service), where every
  // step is two to three times slower than on a laptop: a relaunch and two deep links alone took
  // over 90 s there.
  timeout: env.CI ? 180_000 : 90_000,
  expect: { timeout: env.CI ? 30_000 : 15_000 },
  // Screenshots come from the emulator, not the machine running the tests, so the saved pictures
  // are not per operating system. Each project has its own test folder, so the path is unique.
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
  reporter: [
    ...consoleReporter(),
    ['html', { open: 'never' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    ['allure-playwright', { resultsDir: 'allure-results' }],
    ...historyReporter(),
  ],
  // Each project matches its own folder under tests/ only: a bare /android\// also matched
  // tests/playwright-android/, which then ran in two projects at once.
  projects: [
    // Names what is missing (SDK, emulator, apps) before any Android test starts.
    { name: 'device', testMatch: /[\\/]tests[\\/]setup[\\/].*\.setup\.ts$/ },
    // Appium's fake driver: the framework's own plumbing, on any machine (no device).
    { name: 'fake', testMatch: /[\\/]tests[\\/]fake[\\/].*\.spec\.ts$/, use: { platform: 'fake' } },
    // The demo app on an Android emulator or phone. `pnpm mobile doctor` says what is missing.
    {
      name: 'android',
      dependencies: ['device'],
      testMatch: /[\\/]tests[\\/]android[\\/].*\.spec\.ts$/,
      use: { platform: 'android' },
    },
    // The browser projects drive one device (AIQA_ANDROID_UDID) and two of them must not run at
    // once on it, so they are left out of a parallel run over a device pool.
    ...(pool.length > 1
      ? []
      : [
          // Chrome on the device with a page served from this machine, through Appium and Chromedriver.
          {
            name: 'android-chrome',
            dependencies: ['device'],
            testMatch: /[\\/]tests[\\/]web[\\/].*\.spec\.ts$/,
          },
          // The same page through Playwright's own experimental Android support, for comparison. After
          // the Appium projects: both drive the device's UI automation, so never at the same time.
          {
            name: 'android-playwright',
            dependencies: ['device'],
            testMatch: /[\\/]tests[\\/]playwright-android[\\/].*\.spec\.ts$/,
          },
        ]),
    // ApiDemos: classic Android views, toasts, the notification shade. Its own worker and session.
    {
      name: 'android-apidemos',
      dependencies: ['device'],
      testMatch: /[\\/]tests[\\/]apidemos[\\/].*\.spec\.ts$/,
      use: { platform: 'android', appName: 'apidemos' },
    },
  ],
});
