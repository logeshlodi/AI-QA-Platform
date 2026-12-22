// The mobile doctor: checks the Android SDK, memory, drivers and app path are ready, and prints
// what is missing.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  androidEnv,
  avds,
  findJavaHome,
  findSdk,
  parseAdbDevices,
  sdkTools,
  systemImages,
} from './android-sdk';
import { APPS, appState } from './apps';
import { focusedWindow, isErrorDialog } from './emulator';
import { PACKAGE_DIR, type MobileConfig } from './config';

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
  /** What to do when it is not ok. */
  fix?: string;
}

/**
 * Everything an Android run needs, checked without changing anything. `pnpm mobile doctor` prints
 * it; the android project's setup step fails with it, so a missing piece is named before any test runs.
 */
export async function checkReadiness(
  config: MobileConfig,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Check[]> {
  const checks: Check[] = [];
  const sdk = findSdk(env);
  checks.push({
    name: 'Android SDK',
    ok: Boolean(sdk),
    detail: sdk ?? 'not found',
    fix: 'Install Android Studio, or set ANDROID_HOME to an SDK with platform-tools.',
  });

  const java = findJavaHome(env);
  checks.push({
    name: 'JDK',
    ok: Boolean(java),
    detail: java ?? 'not found',
    fix: 'Install a JDK (Temurin 21 or later), or set JAVA_HOME. UiAutomator2 signs its helper apps with it.',
  });

  const drivers = installedDrivers();
  checks.push({
    name: 'Appium driver',
    ok: drivers.includes('appium-uiautomator2-driver'),
    detail: drivers.length ? drivers.join(', ') : 'none',
    fix: 'Run pnpm install: the driver is a dependency of packages/mobile-framework.',
  });
  const serverApk = uiautomator2ServerApk();
  if (serverApk) checks.push(apkPathCheck(serverApk));

  for (const app of Object.values(APPS)) {
    const state = await appState(app, config.appsDir);
    checks.push({
      name: `App: ${app.title}`,
      ok: state === 'ok',
      detail: state === 'ok' ? `${app.version}, SHA-256 verified` : state,
      fix: 'Run: pnpm mobile apps',
    });
  }

  if (!sdk) return checks;
  const tools = sdkTools(sdk);
  const devices = readDevices(tools.adb);
  const ready = devices.filter((d) => d.state === 'device');
  const images = systemImages(sdk);
  const defined = avds(env);

  // A system dialog over the screen ("System UI isn't responding") hides the app from every test.
  const front = ready.find((d) => !config.udid || d.serial === config.udid);
  if (front) {
    const focus = focusedWindow(
      (() => {
        try {
          return execFileSync(tools.adb, ['-s', front.serial, 'shell', 'dumpsys', 'window'], {
            encoding: 'utf8',
            env: androidEnv(),
            timeout: 20_000,
            stdio: ['ignore', 'pipe', 'ignore'],
          });
        } catch {
          return '';
        }
      })(),
    );
    checks.push({
      name: 'Screen',
      ok: !isErrorDialog(focus),
      detail: focus ? `in front: ${focus}` : 'unknown',
      fix: 'Restart the emulator with pnpm mobile emulator --wait (add --no-window under a CI service): it hides Android error dialogs before the tests start.',
    });
  }

  if (config.devices.length) {
    const missing = config.devices.filter((serial) => !ready.some((d) => d.serial === serial));
    checks.push({
      name: 'Device pool (AIQA_ANDROID_UDIDS)',
      ok: missing.length === 0,
      detail: missing.length
        ? `not in adb devices: ${missing.join(', ')}`
        : `${config.devices.length} connected: ${config.devices.join(', ')}`,
      fix: `Boot them with pnpm mobile emulator --count ${config.devices.length} --wait, or list only the devices you have.`,
    });
    return checks;
  }

  if (config.udid) {
    const found = ready.some((d) => d.serial === config.udid);
    checks.push({
      name: 'Device (AIQA_ANDROID_UDID)',
      ok: found,
      detail: found ? `${config.udid} is connected` : `${config.udid} is not in adb devices`,
      fix: 'Connect the device and allow USB debugging, or unset AIQA_ANDROID_UDID to use the emulator.',
    });
    return checks;
  }

  if (ready.length === 0) checks.push(memoryCheck(os.freemem(), env));
  checks.push({
    name: 'System image',
    ok: images.some((i) => i.includes('x86_64') || i.includes('arm64')),
    detail: images.length ? images.join(', ') : 'none installed',
    fix: 'Android Studio > SDK Manager > SDK Platforms > Show Package Details > Android 14 (API 34) > Google APIs Intel x86_64 Atom System Image.',
  });
  checks.push({
    name: `Emulator "${config.avd}"`,
    ok: defined.includes(config.avd) || ready.length > 0,
    detail: defined.includes(config.avd)
      ? 'defined'
      : ready.length
        ? `not defined, but ${ready.map((d) => d.serial).join(', ')} is connected and will be used`
        : `not defined (have: ${defined.join(', ') || 'none'})`,
    fix: `Android Studio > Device Manager > Create virtual device > Pixel 7 > the API 34 Google APIs image > name it ${config.avd}. Or set AIQA_AVD to one you have.`,
  });
  checks.push({
    name: 'Android Emulator',
    ok: fs.existsSync(tools.emulator) || ready.length > 0,
    detail: fs.existsSync(tools.emulator)
      ? 'installed (`pnpm mobile doctor --accel` also checks hardware acceleration)'
      : 'not installed',
    fix: 'Android Studio > SDK Manager > SDK Tools > Android Emulator.',
  });
  return checks;
}

/**
 * Memory for the emulator about to boot: its 4 GB plus headroom (AIQA_MIN_FREE_MEMORY_GB, default 5).
 * On 30 Nov an emulator booted with Docker's VM, an idle kind cluster and desktop apps holding the
 * rest; the machine ran out, the CPU sat at 99%, and Azure DevOps lost its agent and abandoned the
 * run. Failing here names the problem instead.
 */
export function memoryCheck(availableBytes: number, env: NodeJS.ProcessEnv = process.env): Check {
  const needGb = Number(env.AIQA_MIN_FREE_MEMORY_GB ?? 5);
  const haveGb = availableBytes / 2 ** 30;
  return {
    name: 'Memory',
    ok: haveGb >= needGb,
    detail: `${haveGb.toFixed(1)} GB available, the emulator needs ${needGb} GB`,
    fix: "Close what is not needed for the run: a kind cluster (docker stop aiqa-control-plane), apps, browsers. Docker's WSL VM keeps memory it no longer uses; see docs/STATUS.md for the .wslconfig limit.",
  };
}

/**
 * The UiAutomator2 server APK that Appium installs on the device, as the driver resolves it, or
 * undefined when the driver is not installed.
 */
export function uiautomator2ServerApk(): string | undefined {
  try {
    const driverDir = path.dirname(
      fs.realpathSync(path.join(PACKAGE_DIR, 'node_modules', 'appium-uiautomator2-driver', 'package.json')),
    );
    const apks = path.join(driverDir, 'node_modules', 'appium-uiautomator2-server', 'apks');
    const apk = fs.readdirSync(apks).find((f) => /^appium-uiautomator2-server-v[\d.]+\.apk$/.test(f));
    // The path Appium hands to adb goes through the driver's own node_modules, not the resolved one.
    return apk && path.join(driverDir, 'node_modules', 'appium-uiautomator2-server', 'apks', apk);
  } catch {
    return undefined; // no driver: the Appium driver check above already says so
  }
}

/**
 * adb.exe does not support long paths: past 260 characters it cannot open the APK it is asked to
 * install ("failed to stat"), even with Windows' long paths switched on, and every session fails.
 * Jenkins' default workspace under AppData made the server APK 268 characters deep.
 */
export function apkPathCheck(apkPath: string, platform: NodeJS.Platform = process.platform): Check {
  const limit = 259;
  return {
    name: 'Path adb installs from',
    ok: platform !== 'win32' || apkPath.length <= limit,
    detail: `${apkPath.length} characters${platform === 'win32' ? `, adb.exe reads at most ${limit}` : ''}`,
    fix: 'Run from a shorter folder: adb.exe cannot read past 260 characters. In Jenkins, a customWorkspace such as C:\\jenkins\\aiqa (Jenkinsfile.windows does this).',
  };
}

/** Driver packages Appium will find through APPIUM_HOME: the package's own dependencies. */
export function installedDrivers(): string[] {
  const manifest = JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  return Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })
    .filter((name) => /appium-.*-driver$|^@appium\/.*-driver$/.test(name))
    .filter((name) => fs.existsSync(path.join(PACKAGE_DIR, 'node_modules', name, 'package.json')))
    .sort((a, b) => a.localeCompare(b));
}

function readDevices(adb: string) {
  try {
    return parseAdbDevices(
      execFileSync(adb, ['devices'], { encoding: 'utf8', env: androidEnv(), timeout: 15_000 }),
    );
  } catch {
    return [];
  }
}

export function formatChecks(checks: Check[]): string {
  const lines = checks.map(
    (c) => `${c.ok ? 'ok  ' : 'FIX '} ${c.name}: ${c.detail}${c.ok || !c.fix ? '' : `\n       ${c.fix}`}`,
  );
  const failing = checks.filter((c) => !c.ok).length;
  lines.push('', failing ? `${failing} thing(s) to fix before an Android run.` : 'Ready for an Android run.');
  return lines.join('\n');
}
