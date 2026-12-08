import { execFileSync } from 'node:child_process';
import { androidEnv } from './android-sdk';

/**
 * Getting an emulator ready for tests, and knowing when it is not.
 *
 * Under a CI service (Jenkins and the Azure DevOps agent run as Windows services, with no desktop)
 * an emulator with a window and the host GPU renders so slowly that Android declares its own
 * System UI unresponsive and puts an "isn't responding" dialog over every app. Every test then
 * waits out its timeout behind the dialog. So in CI the emulator runs without a window on the
 * software renderer (as on GitHub's runners), and Android's error dialogs, which only exist to
 * warn a person, are switched off before the tests start.
 */

/** Emulator flags: `--no-window` adds the headless set that works in a service or on a runner. */
export function emulatorArgs(avd: string, noWindow: boolean, instance?: number): string[] {
  const args = ['-avd', avd, '-no-snapshot-save', '-no-boot-anim'];
  if (noWindow) args.push('-no-window', '-gpu', 'swiftshader_indirect', '-no-audio');
  // Several copies of one AVD at once (a parallel run): each is read-only, so none locks or
  // changes the AVD's files, and each gets its own console port, which names it emulator-<port>.
  if (instance !== undefined) args.push('-read-only', '-port', String(emulatorPort(instance)));
  return args;
}

/** The console port of the n-th emulator copy (0, 1, ...): 5554, 5556, ... as adb names them. */
export function emulatorPort(instance: number): number {
  return 5554 + 2 * instance;
}

/** The window in front, from `dumpsys window`: an app's activity, or a system dialog. */
export function focusedWindow(dumpsysWindow: string): string | undefined {
  // "mCurrentFocus=Window{<hash> u0 <name>}": the name is everything after the second space.
  const marker = 'mCurrentFocus=Window{';
  const at = dumpsysWindow.indexOf(marker);
  const end = at < 0 ? -1 : dumpsysWindow.indexOf('}', at);
  if (end < 0) return undefined;
  const [hash, user, ...name] = dumpsysWindow.slice(at + marker.length, end).split(' ');
  if (!hash || !user || /\s/.test(hash + user)) return undefined;
  return name.join(' ').trim() || undefined;
}

/** Whether a system error dialog ("Application Not Responding", "... has stopped") is in front. */
export function isErrorDialog(focus: string | undefined): boolean {
  return !!focus && /Application Not Responding|Application Error|isn't responding|has stopped/i.test(focus);
}

function adb(adbPath: string, args: string[], serial?: string): string {
  try {
    return execFileSync(adbPath, [...(serial ? ['-s', serial] : []), ...args], {
      encoding: 'utf8',
      env: androidEnv(),
      timeout: 20_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return '';
  }
}

/**
 * The Play Store updates Chrome and the WebView on its own, with no sign-in, also in the middle of
 * a run: on 29 Nov the WebView went from 113 to 157 after `pnpm mobile chromedriver` had fetched the
 * driver for 113, and every WebView test failed with "No Chromedriver found". Switched off for the
 * test emulator, so the versions stay what the Chromedriver step saw. Undo with
 * `adb shell pm enable com.android.vending`.
 */
export const PLAY_STORE = 'com.android.vending';

/**
 * After boot: stop the Play Store updating apps, hide error dialogs, close any that are open, and
 * wait until nothing covers the screen. Returns what is in front at the end, so the caller can say
 * what went wrong.
 */
export async function prepareForTests(
  adbPath: string,
  serial?: string,
  timeoutMs = 60_000,
): Promise<{ ok: boolean; focus?: string }> {
  // Absent on images without Google Play: the command then fails, which is fine.
  adb(adbPath, ['shell', 'pm', 'disable-user', '--user', '0', PLAY_STORE], serial);
  adb(adbPath, ['shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1'], serial);
  const started = Date.now();
  let focus: string | undefined;
  while (Date.now() - started < timeoutMs) {
    focus = focusedWindow(adb(adbPath, ['shell', 'dumpsys', 'window'], serial));
    if (focus && !isErrorDialog(focus)) return { ok: true, focus };
    adb(adbPath, ['shell', 'am', 'broadcast', '-a', 'android.intent.action.CLOSE_SYSTEM_DIALOGS'], serial);
    adb(adbPath, ['shell', 'input', 'keyevent', 'KEYCODE_HOME'], serial);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  return { ok: false, focus };
}
