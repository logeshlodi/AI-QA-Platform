import { z } from 'zod';
import type { Browser } from 'webdriverio';
import { isOnline as hasDefaultNetwork } from './device';
import type { FingerprintSetup } from './screens/system';

/**
 * The conditions a phone meets in a user's hand, set on the emulator for one test and put back
 * after it: a slow network, a small phone or a tablet screen, Android reclaiming memory, and Android
 * killing the app while it is in the background. Each setter returns a function that restores what
 * it changed, so a spec writes `const restore = await x(); try { ... } finally { await restore(); }`.
 */

/** The emulator's network speeds (Android emulator console names), slowest first. */
export const NETWORK_PROFILES = ['gsm', 'gprs', 'edge', 'umts', 'hsdpa', 'lte', 'full'] as const;
export type NetworkProfile = (typeof NETWORK_PROFILES)[number];

/**
 * Sets the emulator's network speed (UiAutomator2's `mobile: networkSpeed`; emulators only): `edge`
 * is about 118 kbit/s down, `umts` (3G) about 384 kbit/s. Returns a function that sets it back to
 * full speed.
 */
export async function setNetworkProfile(
  driver: Browser,
  profile: NetworkProfile,
): Promise<() => Promise<void>> {
  await driver.execute('mobile: networkSpeed', { speed: profile });
  return async () => void (await driver.execute('mobile: networkSpeed', { speed: 'full' }));
}

/** A page that a webview on the device reports through its DevTools socket. */
const WebviewPage = z.object({
  url: z.string().default(''),
  title: z.string().default(''),
  type: z.string().default(''),
});
export type WebviewPage = z.infer<typeof WebviewPage>;
const WebviewsMapping = z.array(z.object({ pages: z.array(WebviewPage).optional() }).passthrough());

/**
 * The pages every webview on the device has open, with each page's address and title, as the
 * webview's own DevTools socket reports them (UiAutomator2's `mobile: getContexts`). Unlike a
 * command sent through Chromedriver, this answers while a page is still loading: on a slow network
 * Chromedriver held every command until the page finished, which on EDGE and 3G could take longer
 * than Appium waits for it (15 Dec: four minutes, then a timeout, on every try of a run).
 */
export async function webviewPages(driver: Browser): Promise<WebviewPage[]> {
  const mapping = WebviewsMapping.parse(await driver.execute('mobile: getContexts'));
  return mapping.flatMap((webview) => webview.pages ?? []).filter((page) => page.type === 'page');
}

/** A screen as Android's window manager sets it: pixels and density (dpi). */
export interface ScreenShape {
  width: number;
  height: number;
  density: number;
}

/**
 * Screens the layout is checked on, all on the one emulator (`wm size` and `wm density` change what
 * the app is told, with no second emulator to boot): a small, low-density phone, and a 10-inch tablet.
 */
export const SCREENS = {
  smallPhone: { width: 720, height: 1280, density: 280 },
  tablet: { width: 1600, height: 2560, density: 320 },
} as const satisfies Record<string, ScreenShape>;

async function shell(driver: Browser, command: string, args: string[]): Promise<string> {
  return String(await driver.execute('mobile: shell', { command, args, timeout: 20_000 }));
}

/**
 * Gives the device another screen size and density, as a different phone or a tablet would have.
 * Returns a function that puts the emulator's own back (`wm size reset`, `wm density reset`).
 */
export async function setScreen(driver: Browser, shape: ScreenShape): Promise<() => Promise<void>> {
  await shell(driver, 'wm', ['size', `${shape.width}x${shape.height}`]);
  await shell(driver, 'wm', ['density', String(shape.density)]);
  return async () => {
    await shell(driver, 'wm', ['size', 'reset']);
    await shell(driver, 'wm', ['density', 'reset']);
  };
}

/**
 * Draws the app at another screen density on the same screen size, as a phone with denser or
 * coarser pixels would: text and icons get more or fewer pixels each. Returns the undo.
 */
export async function setDensity(driver: Browser, density: number): Promise<() => Promise<void>> {
  await shell(driver, 'wm', ['density', String(density)]);
  return async () => void (await shell(driver, 'wm', ['density', 'reset']));
}

/** The size and density the window manager reports now ("Override size: 720x1280", or the physical one). */
export async function screenNow(driver: Browser): Promise<ScreenShape> {
  const size = await shell(driver, 'wm', ['size']);
  const density = await shell(driver, 'wm', ['density']);
  const [width, height] = (
    /Override size:\s*(\d+)x(\d+)/.exec(size) ??
    /Physical size:\s*(\d+)x(\d+)/.exec(size) ??
    []
  )
    .slice(1)
    .map(Number);
  const dpi = Number(
    (/Override density:\s*(\d+)/.exec(density) ?? /Physical density:\s*(\d+)/.exec(density))?.[1],
  );
  return { width: width ?? 0, height: height ?? 0, density: dpi };
}

/**
 * Tells the app that Android is short of memory, as it does before killing apps
 * (`am send-trim-memory`): `RUNNING_CRITICAL` while it is in front, `COMPLETE` once it is in the
 * background and next in line to be killed. A well-behaved app frees caches and carries on.
 */
export async function trimMemory(
  driver: Browser,
  appId: string,
  level: 'RUNNING_CRITICAL' | 'COMPLETE',
): Promise<void> {
  await shell(driver, 'am', ['send-trim-memory', appId, level]);
}

/**
 * Kills the app's process while it is in the background, as Android does to reclaim memory (`am
 * kill` only kills a process that is not in front). The user did not close it: opening it again from
 * the recent-apps list must bring back a working app, not a crash.
 */
export async function killInBackground(driver: Browser, appId: string): Promise<void> {
  await driver.execute('mobile: backgroundApp', { seconds: -1 }); // -1: stay in the background
  // The app the user has just left is Android's "previous" app, which `am kill` leaves alone (seen
  // on the emulator: the process stayed). Opening another app first makes it an ordinary cached
  // process, which is what Android reclaims under memory pressure.
  await shell(driver, 'am', ['start', '-W', '-a', 'android.settings.SETTINGS']);
  // Android moves a process it has just left into the "cached" group a moment later, and `am kill`
  // skips it until then (10 Dec: one kill, sent too early, left the process running for good). Ask
  // again until it is gone; on a fast device the first kill already works.
  await driver.waitUntil(
    async () => {
      await shell(driver, 'am', ['kill', appId]);
      return !(await hasProcess(driver, appId));
    },
    { timeout: 30_000, interval: 2_000, timeoutMsg: `am kill did not stop ${appId} in the background` },
  );
}

/** Whether the app has a running process (`pidof`): false after Android killed it. */
export async function hasProcess(driver: Browser, appId: string): Promise<boolean> {
  const out = await shell(driver, 'pidof', [appId]).catch(() => '');
  return /\d+/.test(out);
}

/*
 * Device settings a user changes: larger text, dark mode and battery saver. Each setter reads the
 * setting first and returns a function that puts that value back, so a test never leaves the
 * emulator changed for the next one.
 */

/** A setting Android has never been given reads back as the word "null". */
const unset = (value: string): boolean => value.trim() === '' || value.trim() === 'null';

/** Android's font size (Settings > Display > Font size): 1.0 is the default, 1.3 the largest step. */
export async function setFontScale(driver: Browser, scale: number): Promise<() => Promise<void>> {
  const before = (await shell(driver, 'settings', ['get', 'system', 'font_scale'])).trim();
  await shell(driver, 'settings', ['put', 'system', 'font_scale', String(scale)]);
  return async () => {
    if (unset(before)) await shell(driver, 'settings', ['delete', 'system', 'font_scale']);
    else await shell(driver, 'settings', ['put', 'system', 'font_scale', before]);
  };
}

/** Dark theme (`cmd uimode night`): "Night mode: yes", "no" or "auto" before the change. */
export async function setDarkMode(driver: Browser, on: boolean): Promise<() => Promise<void>> {
  const before = /Night mode:\s*(\w+)/.exec(await shell(driver, 'cmd', ['uimode', 'night']))?.[1] ?? 'no';
  await shell(driver, 'cmd', ['uimode', 'night', on ? 'yes' : 'no']);
  return async () => void (await shell(driver, 'cmd', ['uimode', 'night', before]));
}

/** Whether dark theme is on now. */
export async function isDarkMode(driver: Browser): Promise<boolean> {
  return /Night mode:\s*yes/.test(await shell(driver, 'cmd', ['uimode', 'night']));
}

/**
 * Battery saver, as a user turns it on with the phone off the charger. Android refuses battery
 * saver while the device is charging (an emulator always is: `cmd power set-mode 1` alone left it
 * off), so the battery is first reported as unplugged (`dumpsys battery unplug`). It slows
 * background work and animations, which is what an app under it must survive. The undo turns it
 * off and gives the emulator its real battery state back (`dumpsys battery reset`).
 */
export async function setBatterySaver(driver: Browser, on: boolean): Promise<() => Promise<void>> {
  await shell(driver, 'dumpsys', ['battery', 'unplug']);
  // The power service takes the unplug in a moment after the command returns, and until then it
  // still refuses battery saver: on 15 Dec a single set-mode came too early and the saver stayed off
  // for the whole test. So the mode is set again until Android reports it.
  await driver.waitUntil(
    async () => {
      await shell(driver, 'cmd', ['power', 'set-mode', on ? '1' : '0']);
      return (await isBatterySaver(driver)) === on;
    },
    { timeout: 20_000, interval: 1_000, timeoutMsg: `Battery saver did not turn ${on ? 'on' : 'off'}` },
  );
  return async () => {
    await shell(driver, 'cmd', ['power', 'set-mode', '0']);
    await shell(driver, 'dumpsys', ['battery', 'reset']);
  };
}

/** Whether battery saver is on now (`settings get global low_power`). */
export async function isBatterySaver(driver: Browser): Promise<boolean> {
  return (await shell(driver, 'settings', ['get', 'global', 'low_power'])).trim() === '1';
}

/**
 * No connection at all: Wi-Fi and mobile data off (`svc wifi|data disable`), as in a lift or on a
 * plane. Returns the undo, which turns both back on.
 *
 * It waits until Android has really dropped the connection, because `svc` returns before it does. A
 * page opened in that gap fails on its DNS lookup instead (11 Dec nightly: the web tab showed
 * ERR_NAME_NOT_RESOLVED where the test expects ERR_INTERNET_DISCONNECTED).
 *
 * The wait asks whether Android still has a default network, not whether anything reads VALIDATED:
 * the short connectivity dump kept the word for a network that was no longer in use, so on the
 * 12 Dec run the check still said online 15 s after both radios were off.
 */
export async function goOffline(driver: Browser): Promise<() => Promise<void>> {
  const undo = async () => {
    await shell(driver, 'svc', ['wifi', 'enable']);
    await shell(driver, 'svc', ['data', 'enable']);
  };
  await shell(driver, 'svc', ['wifi', 'disable']);
  await shell(driver, 'svc', ['data', 'disable']);
  try {
    await driver.waitUntil(async () => !(await hasDefaultNetwork(driver)), {
      timeout: 15_000,
      interval: 500,
      timeoutMsg: 'Android still had a default network 15 s after Wi-Fi and mobile data were turned off',
    });
  } catch (error) {
    // The caller never gets the undo when this throws, so the radios are turned back on here;
    // otherwise every later test on the emulator runs with no network.
    await undo();
    throw error;
  }
  return undo;
}

/** Whether Android has a validated connection again (it can take seconds after Wi-Fi comes back). */
export async function isOnline(driver: Browser): Promise<boolean> {
  return /VALIDATED/.test(await shell(driver, 'dumpsys', ['connectivity', '--short']).catch(() => ''));
}

/**
 * Turns the phone a quarter turn at a time (1 = landscape, 0 = upright), with auto-rotate off so
 * the sensor does not turn it back. An app that locks its orientation stays as it is.
 */
export async function setRotation(
  driver: Browser,
  quarterTurns: 0 | 1 | 2 | 3,
): Promise<() => Promise<void>> {
  const auto = (await shell(driver, 'settings', ['get', 'system', 'accelerometer_rotation'])).trim();
  await shell(driver, 'settings', ['put', 'system', 'accelerometer_rotation', '0']);
  await shell(driver, 'settings', ['put', 'system', 'user_rotation', String(quarterTurns)]);
  return async () => {
    await shell(driver, 'settings', ['put', 'system', 'user_rotation', '0']);
    if (!unset(auto)) await shell(driver, 'settings', ['put', 'system', 'accelerometer_rotation', auto]);
  };
}

/** The display's rotation now, in quarter turns (`dumpsys window displays`: mRotation=ROTATION_90). */
export async function displayRotation(driver: Browser): Promise<number> {
  const degrees = /mDisplayRotation=ROTATION_(\d+)/.exec(
    await shell(driver, 'dumpsys', ['window', 'displays']),
  )?.[1];
  return Number(degrees ?? 0) / 90;
}

/**
 * A fingerprint for the emulator: a screen-lock PIN first (Android needs one before any
 * fingerprint), then Settings' setup with the emulator's virtual sensor touched until it is saved
 * (`mobile: fingerprint` is the emulator console's `finger touch`). Returns the undo: clearing the PIN
 * removes the fingerprint with it, and leaves the device without a lock, as the tests expect.
 */
export async function enrollFingerprint(
  driver: Browser,
  setup: FingerprintSetup,
  finger = 1,
  pin = '1111',
): Promise<() => Promise<void>> {
  await shell(driver, 'locksettings', ['set-pin', pin]);
  const undo = async () => {
    await setup.unlock(pin).catch(() => undefined);
    await shell(driver, 'locksettings', ['clear', '--old', pin]);
  };
  try {
    await setup.open(pin);
    await setup.agree();
    await driver.waitUntil(
      async () => {
        await driver.execute('mobile: fingerprint', { fingerprintId: finger });
        return setup.isAdded();
      },
      { timeout: 60_000, interval: 1_500, timeoutMsg: 'The fingerprint was never saved' },
    );
    await setup.done();
    return undo;
  } catch (error) {
    await undo();
    throw error;
  }
}

/** A fingerprint touch on the emulator's sensor: an enrolled finger passes, any other is refused. */
export async function touchSensor(driver: Browser, finger: number): Promise<void> {
  await driver.execute('mobile: fingerprint', { fingerprintId: finger });
}

/**
 * What the phone's fingerprint service logged most recently, read from the device itself. Appium's
 * own logcat copy is crowded out by its UiAutomator lines: on 15 Dec a failed run's copy held no
 * fingerprint line at all after the enrolment started, so it could not say why a prompt closed.
 */
export async function fingerprintLog(driver: Browser, lines = 40): Promise<string[]> {
  const log = await shell(driver, 'logcat', ['-d', '-v', 'time', '-t', '4000']).catch(
    (error: unknown) => `could not read logcat: ${String(error)}`,
  );
  return log
    .split('\n')
    .filter((line) => /biometric|fingerprint|AuthSession|AuthController|ReactNativeJS/i.test(line))
    .slice(-lines);
}

/**
 * Puts back every device setting these helpers change: font size, dark theme, battery saver and the
 * battery state, screen size and density, the connection, rotation, and the proxy. Each helper already undoes its own change,
 * but an undo cannot run on a device that has stopped answering, and the setting then outlives the
 * test (8 Dec: a 1.3 font size stayed on the emulator after a timed-out test, and every later test
 * failed with it). The fixtures call this when a session starts and after a test fails.
 */
export async function resetDeviceSettings(driver: Browser): Promise<void> {
  const read = (command: string, args: string[]) => shell(driver, command, args).catch(() => '');
  // Only what is actually changed is put back: each of these is a configuration change that
  // restarts the app's activity, and a density or size reset also restarts System UI.
  const steps: [string, string[]][] = [];
  if (!unset(await read('settings', ['get', 'system', 'font_scale'])))
    steps.push(['settings', ['delete', 'system', 'font_scale']]);
  if (await isDarkMode(driver).catch(() => false)) steps.push(['cmd', ['uimode', 'night', 'no']]);
  if (await isBatterySaver(driver).catch(() => false)) steps.push(['cmd', ['power', 'set-mode', '0']]);
  if (/AC powered: false/.test(await read('dumpsys', ['battery'])))
    steps.push(['dumpsys', ['battery', 'reset']]);
  const screen = await read('wm', ['size']);
  if (/Override size/.test(screen)) steps.push(['wm', ['size', 'reset']]);
  if (/Override density/.test(await read('wm', ['density']))) steps.push(['wm', ['density', 'reset']]);
  if ((await read('settings', ['get', 'global', 'wifi_on'])).trim() === '0')
    steps.push(['svc', ['wifi', 'enable']]);
  if ((await read('settings', ['get', 'global', 'mobile_data'])).trim() === '0')
    steps.push(['svc', ['data', 'enable']]);
  if (!['', '0', 'null'].includes((await read('settings', ['get', 'system', 'user_rotation'])).trim()))
    steps.push(['settings', ['put', 'system', 'user_rotation', '0']]);
  if (!['', ':0', 'null'].includes((await read('settings', ['get', 'global', 'http_proxy'])).trim()))
    steps.push(['settings', ['put', 'global', 'http_proxy', ':0']]);
  // Each step on its own: one refused command must not leave the others undone.
  for (const [command, args] of steps) await shell(driver, command, args).catch(() => undefined);
}
