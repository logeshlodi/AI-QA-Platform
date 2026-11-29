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
export function emulatorArgs(avd: string, noWindow: boolean): string[] {
  const args = ['-avd', avd, '-no-snapshot-save', '-no-boot-anim'];
  if (noWindow) args.push('-no-window', '-gpu', 'swiftshader_indirect', '-no-audio');
  return args;
}

/** The window in front, from `dumpsys window`: an app's activity, or a system dialog. */
export function focusedWindow(dumpsysWindow: string): string | undefined {
  return /mCurrentFocus=Window\{\S+ \S+ ([^}]+)\}/.exec(dumpsysWindow)?.[1]?.trim();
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
 * After boot: hide error dialogs, close any that are open, and wait until nothing covers the
 * screen. Returns what is in front at the end, so the caller can say what went wrong.
 */
export async function prepareForTests(
  adbPath: string,
  serial?: string,
  timeoutMs = 60_000,
): Promise<{ ok: boolean; focus?: string }> {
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
