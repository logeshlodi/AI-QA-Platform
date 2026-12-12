import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isGridProvider, uploadApp } from '@aiqa/shared';
import { androidEnv, findSdk, parseAdbDevices, sdkTools } from './android-sdk';
import { APPS, appPath, appState, download, type AppName } from './apps';
import { emulatorArgs, emulatorPort, prepareForTests } from './emulator';
import {
  BROWSER_PACKAGES,
  cftPlatform,
  installChromedriver,
  parseVersionName,
  resolveChromedriver,
  trustForAppium,
} from './chromedriver';
import { mobileConfig, PACKAGE_DIR } from './config';
import { checkReadiness, formatChecks } from './doctor';
import { compareWithBaseline, formatScan, masvsGroups, parseBaseline, scanWithMobsf } from './masvs';

// pnpm mobile doctor            what an Android run needs, and what is missing (changes nothing)
// pnpm mobile doctor --accel    also asks the emulator whether hardware acceleration works
// pnpm mobile apps              downloads the pinned apps and checks their SHA-256
// pnpm mobile chromedriver      downloads the Chromedrivers for the device's Chrome and WebView (device running)
// pnpm mobile emulator          boots the configured emulator in its own window (Appium can also boot it)
// pnpm mobile emulator --wait   ...and waits until Android has started and nothing covers the screen
//                  --no-window  headless, software GPU: for CI services and runners (src/emulator.ts)
//                  --count 2    two read-only copies (emulator-5554, -5556) for a parallel run
// pnpm mobile emulator stop     shuts down every running emulator
// pnpm mobile grid-upload <browserstack|saucelabs|lambdatest> [--app apidemos]
//                               uploads the pinned app to a cloud grid; the last line is its AIQA_GRID_APP
// pnpm mobile masvs [--update-baseline]
//                               static security scan (MobSF in Docker) against masvs-baseline.json

const config = mobileConfig();
const [command = 'doctor', ...rest] = process.argv.slice(2);

async function main(): Promise<number> {
  switch (command) {
    case 'doctor': {
      const checks = await checkReadiness(config);
      console.log(formatChecks(checks));
      if (rest.includes('--accel')) console.log(`\n${accelCheck()}`);
      return checks.every((c) => c.ok) ? 0 : 1;
    }
    case 'apps': {
      for (const app of Object.values(APPS)) {
        const state = await appState(app, config.appsDir);
        if (state === 'ok') {
          console.log(`ok   ${app.title} ${app.version} (already here, SHA-256 verified)`);
          continue;
        }
        console.log(
          `get  ${app.title} ${app.version}, ${(app.bytes / 1e6).toFixed(1)} MB, ${app.licence}\n     ${app.url}`,
        );
        const file = await download(app, config.appsDir);
        console.log(`ok   ${file}`);
      }
      return 0;
    }
    case 'chromedriver': {
      const sdk = findSdk();
      if (!sdk) throw new Error('No Android SDK: run pnpm mobile doctor');
      const adb = sdkTools(sdk).adb;
      const serial =
        config.udid ??
        parseAdbDevices(execFileSync(adb, ['devices'], { encoding: 'utf8', env: androidEnv() })).find(
          (d) => d.state === 'device',
        )?.serial;
      if (!serial) throw new Error('No device is running. Start the emulator first: pnpm mobile emulator');
      const versions = new Map<string, string>();
      for (const pkg of BROWSER_PACKAGES) {
        const dump = execFileSync(adb, ['-s', serial, 'shell', 'dumpsys', 'package', pkg], {
          encoding: 'utf8',
          env: androidEnv(),
          maxBuffer: 32 * 1024 * 1024,
        });
        const version = parseVersionName(dump);
        if (version) versions.set(pkg, version);
      }
      if (versions.size === 0) throw new Error(`${serial} has neither Chrome nor a WebView`);
      const platform = cftPlatform();
      for (const [pkg, version] of versions) {
        const pick = await resolveChromedriver(version, platform);
        console.log(`get  Chromedriver ${pick.version} for ${pkg} ${version}\n     ${pick.url}`);
        const file = await installChromedriver(pick, platform, config.chromedriverDir);
        console.log(`ok   ${file}\n     trusted for Appium (sha256 ${trustForAppium(file).slice(0, 12)}...)`);
      }
      return 0;
    }
    case 'emulator': {
      const sdk = findSdk();
      if (!sdk) throw new Error('No Android SDK: run pnpm mobile doctor');
      const tools = sdkTools(sdk);
      if (rest[0] === 'stop') {
        const devices = parseAdbDevices(
          execFileSync(tools.adb, ['devices'], { encoding: 'utf8', env: androidEnv() }),
        );
        for (const d of devices.filter((x) => x.emulator)) {
          execFileSync(tools.adb, ['-s', d.serial, 'emu', 'kill'], { env: androidEnv() });
          console.log(`stopped ${d.serial}`);
        }
        return 0;
      }
      const at = rest.indexOf('--count');
      const count = at >= 0 ? Number(rest[at + 1]) : 0;
      if (at >= 0 && !(Number.isInteger(count) && count >= 1 && count <= 4))
        throw new Error('--count takes 1 to 4 (each emulator needs about 2 CPU cores and 3 GB of RAM)');
      const listed = parseAdbDevices(
        execFileSync(tools.adb, ['devices'], { encoding: 'utf8', env: androidEnv() }),
      );
      // Without --count: one emulator, whichever serial it gets. With it: emulator-5554, -5556, ...
      const wanted = count
        ? Array.from({ length: count }, (_, i) => `emulator-${emulatorPort(i)}`)
        : [listed.find((d) => d.emulator && d.state === 'device')?.serial];
      for (const [i, serial] of wanted.entries()) {
        if (serial && listed.some((d) => d.serial === serial && d.state === 'device')) {
          console.log(`${serial} is already running`);
          continue;
        }
        const args = emulatorArgs(config.avd, rest.includes('--no-window'), count ? i : undefined);
        const child = spawn(tools.emulator, args, { env: androidEnv(), detached: true, stdio: 'ignore' });
        child.unref();
        console.log(`booting ${config.avd}${count ? ` as emulator-${emulatorPort(i)}` : ''}`);
      }
      if (count) console.log(`for a parallel run: AIQA_ANDROID_UDIDS=${wanted.join(',')}`);
      if (!rest.includes('--wait')) {
        console.log('check with: adb devices');
        return 0;
      }
      const started = Date.now();
      const serials = count ? (wanted as string[]) : [config.udid];
      for (const serial of serials) {
        const name = serial ?? 'Android';
        for (;;) {
          if (Date.now() - started > config.bootTimeoutMs) {
            console.error(`${name} did not finish starting within ${config.bootTimeoutMs / 1000} s`);
            return 1;
          }
          const booted = (() => {
            try {
              return execFileSync(
                tools.adb,
                [...(serial ? ['-s', serial] : []), 'shell', 'getprop', 'sys.boot_completed'],
                { encoding: 'utf8', env: androidEnv(), timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] },
              ).trim();
            } catch {
              return '';
            }
          })();
          if (booted === '1') break;
          await new Promise((resolve) => setTimeout(resolve, 5_000));
        }
        const ready = await prepareForTests(tools.adb, serial);
        if (!ready.ok) {
          console.error(`${name} started, but "${ready.focus}" covers the screen and would not close`);
          return 1;
        }
        console.log(`${name} is ready after ${Math.round((Date.now() - started) / 1000)} s`);
      }
      return 0;
    }
    case 'grid-upload': {
      const provider = rest[0];
      if (!isGridProvider(provider))
        throw new Error('Name the grid: pnpm mobile grid-upload browserstack | saucelabs | lambdatest');
      const at = rest.indexOf('--app');
      const name = (at >= 0 ? rest[at + 1] : 'demo') as AppName;
      const spec = APPS[name];
      if (!spec) throw new Error(`No app "${name}": ${Object.keys(APPS).join(', ')}`);
      // appPath checks the SHA-256, so only the pinned build is ever uploaded.
      const file = await appPath(spec, config.appsDir);
      console.error(`uploading ${spec.title} ${spec.version} to ${provider}`);
      const id = await uploadApp(provider, { name: spec.file, bytes: fs.readFileSync(file) });
      console.log(id);
      return 0;
    }
    case 'masvs':
      return masvs(rest.includes('--update-baseline'));
    default:
      console.error(
        `Unknown command "${command}". Use: doctor [--accel] | apps | chromedriver | emulator [stop] | grid-upload <grid> | masvs`,
      );
      return 2;
  }
}

// Pinned, like every other image: a new MobSF release can add rules, which would show up as new
// findings in an unrelated change. Bump it on purpose and refresh the baseline in the same commit.
const MOBSF_IMAGE = 'opensecurity/mobile-security-framework-mobsf:v4.5.3';
const MOBSF_PORT = Number(process.env.AIQA_MOBSF_PORT ?? 8010);
const BASELINE = path.join(PACKAGE_DIR, 'masvs-baseline.json');
const MASVS_OUT = path.join(PACKAGE_DIR, 'test-results', 'masvs');

/** Starts MobSF for this scan only (127.0.0.1, a key made for the run), scans the demo app, stops it. */
async function masvs(updateBaseline: boolean): Promise<number> {
  const spec = APPS.demo;
  const file = await appPath(spec, config.appsDir);
  const key = randomBytes(32).toString('hex');
  const name = `aiqa-mobsf-${process.pid}`;
  console.log(`starting ${MOBSF_IMAGE} on 127.0.0.1:${MOBSF_PORT}`);
  execFileSync(
    'docker',
    [
      'run',
      '-d',
      '--rm',
      '--name',
      name,
      '-p',
      `127.0.0.1:${MOBSF_PORT}:8000`,
      '-e',
      `MOBSF_API_KEY=${key}`,
      MOBSF_IMAGE,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  try {
    const base = `http://127.0.0.1:${MOBSF_PORT}`;
    const started = Date.now();
    // MobSF migrates its database on first start; a minute or two on a CI runner.
    for (;;) {
      const up = await fetch(base).then(
        (r) => r.ok,
        () => false,
      );
      if (up) break;
      if (Date.now() - started > 300_000) throw new Error('MobSF did not answer within 5 minutes');
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
    console.log(`scanning ${spec.title} ${spec.version} (a few minutes for a large app)`);
    const { scorecard, report } = await scanWithMobsf(base, key, {
      name: spec.file,
      bytes: fs.readFileSync(file),
    });
    fs.mkdirSync(MASVS_OUT, { recursive: true });
    fs.writeFileSync(path.join(MASVS_OUT, 'scorecard.json'), JSON.stringify(scorecard, null, 2));
    fs.writeFileSync(path.join(MASVS_OUT, 'report.json'), JSON.stringify(report));
    if (updateBaseline) {
      // Sorted by text so that the committed baseline keeps a stable order between scans.
      const titles = [...new Set(scorecard.high.map((f) => f.title))].sort((a, b) => a.localeCompare(b));
      const baseline = { app: spec.name, version: spec.version, high: titles };
      fs.writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
      console.log(`baseline written: ${titles.length} high findings`);
    }
    if (!fs.existsSync(BASELINE))
      throw new Error(
        'No masvs-baseline.json yet: run pnpm mobile masvs --update-baseline once, and commit it',
      );
    const baseline = parseBaseline(JSON.parse(fs.readFileSync(BASELINE, 'utf8')));
    if (baseline.version !== spec.version)
      throw new Error(
        `masvs-baseline.json is for ${baseline.version}, the app is ${spec.version}: run with --update-baseline`,
      );
    const comparison = compareWithBaseline(scorecard.high, baseline);
    const summary = formatScan(scorecard, comparison, masvsGroups(report));
    fs.writeFileSync(path.join(MASVS_OUT, 'summary.txt'), `${summary}\n`);
    console.log(summary);
    return comparison.added.length ? 1 : 0;
  } finally {
    execFileSync('docker', ['stop', name], { stdio: 'ignore' });
  }
}

function accelCheck(): string {
  const sdk = findSdk();
  if (!sdk) return 'acceleration: no SDK';
  try {
    return execFileSync(sdkTools(sdk).emulator, ['-accel-check'], {
      encoding: 'utf8',
      env: androidEnv(),
      timeout: 60_000,
    });
  } catch (error) {
    return `acceleration check failed: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`;
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
