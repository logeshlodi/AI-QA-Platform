import os from 'node:os';
import path from 'node:path';

/** The package folder: Appium's home, so the drivers pinned in its package.json are the ones it loads. */
export const PACKAGE_DIR = path.resolve(__dirname, '..');
export const REPO_ROOT = path.resolve(PACKAGE_DIR, '..', '..');

export type VideoMode = 'on' | 'failure' | 'retry' | 'off';

export interface MobileConfig {
  /** The emulator Appium starts when no device is attached (Android Studio's Device Manager name). */
  avd: string;
  /** A specific device from `adb devices` (a USB phone, or `emulator-5554`); Appium picks one if unset. */
  udid?: string;
  /**
   * A pool of devices for parallel runs (AIQA_ANDROID_UDIDS=emulator-5554,emulator-5556): one
   * Playwright worker per device, each with its own ports. Empty for the usual one-device run.
   */
  devices: string[];
  /** Where the downloaded apps live. Never committed. */
  appsDir: string;
  /** Where `pnpm mobile chromedriver` keeps the Chromedrivers for the device's Chrome and WebView. */
  chromedriverDir: string;
  /**
   * Screen recording: `on` records every test and keeps every video, `failure` records every test and
   * keeps the failing ones' (the laptop's default), `retry` records only retries (the CI default:
   * the encoder costs the headless emulator CPU on every test, and a first failure is retried
   * anyway), `off` never records.
   */
  video: VideoMode;
  /** How long Appium may take to boot the emulator, in ms. A cold boot on the laptop is about a minute. */
  bootTimeoutMs: number;
}

/** Settings from the environment, with the laptop's defaults. Every variable is documented in the README. */
export function mobileConfig(env: NodeJS.ProcessEnv = process.env): MobileConfig {
  return {
    avd: env.AIQA_AVD?.trim() || 'aiqa_api34',
    udid: env.AIQA_ANDROID_UDID?.trim() || undefined,
    devices: [
      ...new Set(
        (env.AIQA_ANDROID_UDIDS ?? '')
          .split(',')
          .map((d) => d.trim())
          .filter(Boolean),
      ),
    ],
    appsDir: home(env.AIQA_APPS_DIR) || path.join(REPO_ROOT, '.aiqa', 'mobile', 'apps'),
    chromedriverDir:
      home(env.AIQA_CHROMEDRIVER_DIR) || path.join(REPO_ROOT, '.aiqa', 'mobile', 'chromedriver'),
    video: videoMode(env),
    bootTimeoutMs: Number(env.AIQA_AVD_BOOT_TIMEOUT_MS ?? 180_000),
  };
}

function videoMode(env: NodeJS.ProcessEnv): VideoMode {
  const v = env.AIQA_MOBILE_VIDEO?.trim();
  if (v === 'on' || v === 'failure' || v === 'retry' || v === 'off') return v;
  const ci = !!env.CI && env.CI !== 'false' && env.CI !== '0';
  return ci ? 'retry' : 'failure';
}

/** `~/x` is the user's home folder, so CI can name a cache kept between builds the same way on any OS. */
function home(value: string | undefined): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  return v === '~' || v.startsWith('~/') || v.startsWith('~\\') ? path.join(os.homedir(), v.slice(1)) : v;
}
