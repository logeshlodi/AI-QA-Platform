import fs from 'node:fs';
import path from 'node:path';
import type { AppSpec } from './apps';
import { PACKAGE_DIR, type MobileConfig } from './config';

/** W3C capabilities: plain keys for the standard ones, `appium:` for everything Appium adds. */
export type Capabilities = Record<string, string | number | boolean | undefined>;

/**
 * An Android session on UiAutomator2. If no device is attached, Appium boots the configured
 * emulator itself (`appium:avd`). Choices that make runs steadier are explained inline.
 */
export function androidCapabilities(
  app: AppSpec,
  apk: string,
  config: MobileConfig,
  slot?: DeviceSlot,
): Capabilities {
  return {
    platformName: 'Android',
    'appium:automationName': 'UiAutomator2',
    'appium:app': apk,
    'appium:appPackage': app.appPackage,
    'appium:appActivity': app.appActivity,
    // Expo shows a splash activity first; wait for the app's own package, any activity.
    'appium:appWaitActivity': '*',
    ...(slot
      ? {
          'appium:udid': slot.udid,
          'appium:systemPort': slot.systemPort,
          'appium:chromedriverPort': slot.chromedriverPort,
          'appium:mjpegServerPort': slot.mjpegServerPort,
        }
      : config.udid
        ? { 'appium:udid': config.udid }
        : { 'appium:avd': config.avd }),
    'appium:avdLaunchTimeout': config.bootTimeoutMs,
    'appium:avdReadyTimeout': config.bootTimeoutMs,
    // Animations make positions move under a tap; switched off for the session, restored after.
    'appium:disableWindowAnimation': true,
    // Permissions are tested on purpose (Sprint M2), not granted behind the tests' back.
    'appium:autoGrantPermissions': false,
    // A session is kept for the whole worker; tests relaunch the app instead of creating sessions.
    'appium:newCommandTimeout': 300,
    'appium:uiautomator2ServerInstallTimeout': 120_000,
    // On a busy CI machine (headless emulator on the software renderer) the UiAutomator2 server can
    // take well over the default 30 s to come up, also when Appium restarts it after a crash.
    'appium:uiautomator2ServerLaunchTimeout': 120_000,
    'appium:adbExecTimeout': 60_000,
    // UiAutomator2 waits up to 10 s for the app to go idle before every find and every page source.
    // A React Native app with running animations never does, so each step took seconds on the
    // emulator. Steps still wait for what they need (waitForDisplayed, expect.poll).
    'appium:settings[waitForIdleTimeout]': 0,
    // Web content (Chrome, WebViews) is driven by a Chromedriver matching the browser's version.
    // `pnpm mobile chromedriver` puts them in this folder; Appium picks the one that fits and never
    // downloads one itself.
    ...(fs.existsSync(config.chromedriverDir)
      ? { 'appium:chromedriverExecutableDir': config.chromedriverDir }
      : {}),
    // The soft keyboard stays real (UiAutomator2's `hideKeyboard` capability would remove it for
    // the whole session); screens hide it themselves when it covers a button.
  };
}

/** One device of the pool and the ports its session uses on this machine. */
export interface DeviceSlot {
  udid: string;
  systemPort: number;
  chromedriverPort: number;
  mjpegServerPort: number;
}

/**
 * The device and ports for a Playwright worker when AIQA_ANDROID_UDIDS lists a pool. Sessions on
 * the same machine must not share UiAutomator2's system port (the forward from this machine to the
 * device's server), Chromedriver's port or the MJPEG screen-stream port, or the second session
 * takes over the first one's device. Each worker gets the device at its parallel index, and ports
 * offset by the same index from Appium's defaults; there are never more workers than devices.
 */
export function deviceSlot(config: MobileConfig, parallelIndex: number): DeviceSlot | undefined {
  if (config.devices.length === 0) return undefined;
  if (parallelIndex >= config.devices.length)
    throw new Error(
      `Worker ${parallelIndex + 1} has no device: AIQA_ANDROID_UDIDS lists ${config.devices.length}. Run with --workers=${config.devices.length}.`,
    );
  return {
    udid: config.devices[parallelIndex]!,
    systemPort: 8200 + parallelIndex,
    chromedriverPort: 9515 + parallelIndex,
    mjpegServerPort: 7810 + parallelIndex,
  };
}

/** Appium's fake driver: a pretend app described in XML. No device, so it runs anywhere, CI included. */
export function fakeCapabilities(app = path.join(PACKAGE_DIR, 'fixtures', 'fake-app.xml')): Capabilities {
  return {
    platformName: 'Fake',
    'appium:automationName': 'Fake',
    'appium:deviceName': 'Fake',
    'appium:app': app,
  };
}
