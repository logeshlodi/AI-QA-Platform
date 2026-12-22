// Unit tests for running in parallel over a pool of Android devices.
import { describe, expect, it } from 'vitest';
import { APPS, parsePackageInfo } from '../../src/apps';
import { androidCapabilities, deviceSlot } from '../../src/capabilities';
import { mobileConfig } from '../../src/config';
import { emulatorArgs, emulatorPort } from '../../src/emulator';
import { memoryGrowth, parseBatteryUse, parseGfxinfo, parseProcStatTicks } from '../../src/performance';

describe('a parallel run over a device pool', () => {
  const pool = mobileConfig({ AIQA_ANDROID_UDIDS: ' emulator-5554, emulator-5556,emulator-5554,' });

  it('reads the pool once per device, and is empty for the usual one-device run', () => {
    expect(pool.devices).toEqual(['emulator-5554', 'emulator-5556']);
    expect(mobileConfig({}).devices).toEqual([]);
    expect(deviceSlot(mobileConfig({}), 0)).toBeUndefined();
  });

  it('gives each worker its own device and its own ports', () => {
    const [a, b] = [deviceSlot(pool, 0)!, deviceSlot(pool, 1)!];
    expect(a).toEqual({
      udid: 'emulator-5554',
      systemPort: 8200,
      chromedriverPort: 9515,
      mjpegServerPort: 7810,
    });
    expect(b.udid).toBe('emulator-5556');
    for (const key of ['systemPort', 'chromedriverPort', 'mjpegServerPort'] as const)
      expect(a[key]).not.toBe(b[key]);
    expect(() => deviceSlot(pool, 2)).toThrow(/--workers=2/);
  });

  it('puts the slot into the session, in place of the AVD', () => {
    const caps = androidCapabilities(APPS.demo, 'a.apk', pool, deviceSlot(pool, 1));
    expect(caps).toMatchObject({ 'appium:udid': 'emulator-5556', 'appium:systemPort': 8201 });
    expect(caps['appium:avd']).toBeUndefined();
  });

  it('boots copies of one AVD read-only, each on its own console port', () => {
    expect(emulatorPort(0)).toBe(5554);
    expect(emulatorPort(1)).toBe(5556);
    expect(emulatorArgs('aiqa_api34', true, 1)).toEqual(
      expect.arrayContaining(['-read-only', '-port', '5556']),
    );
    expect(emulatorArgs('aiqa_api34', false)).not.toContain('-read-only');
  });
});

describe('what Android records about an installed app', () => {
  it('reads the version and the install and update times from dumpsys package', () => {
    const dumpsys = [
      'Packages:',
      '  Package [com.wdiodemoapp] (1a2b3c):',
      '    versionCode=21 minSdk=24 targetSdk=36',
      '    versionName=2.2.0',
      '    firstInstallTime=2026-12-08 16:41:48',
      '    lastUpdateTime=2026-12-08 16:43:02',
    ].join('\r\n');
    expect(parsePackageInfo(dumpsys)).toEqual({
      versionName: '2.2.0',
      firstInstallTime: '2026-12-08 16:41:48',
      lastUpdateTime: '2026-12-08 16:43:02',
    });
    expect(parsePackageInfo('Unable to find package: x')).toEqual({});
  });
});

describe('smoothness and memory over a session', () => {
  it('reads frames drawn, janky frames and the 90th percentile from gfxinfo', () => {
    const out = [
      'Stats since: 1234ns',
      'Total frames rendered: 523',
      'Janky frames: 42 (8.03%)',
      '50th percentile: 9ms',
      '90th percentile: 18ms',
    ].join('\n');
    expect(parseGfxinfo(out)).toEqual({ totalFrames: 523, jankyFrames: 42, jankyPercent: 8.03, p90Ms: 18 });
    expect(() => parseGfxinfo('No process found for: x')).toThrow(/No frame stats/);
  });

  it('measures growth from the first sample to the last', () => {
    expect(memoryGrowth([200_000, 210_000, 220_000])).toBeCloseTo(0.1);
    expect(() => memoryGrowth([1])).toThrow(/two samples/);
  });
});

describe('CPU time from /proc/<pid>/stat', () => {
  it('adds user and system ticks, even when the name has spaces', () => {
    const stat = '4321 (com.wdio demo) S 300 300 0 0 -1 1077952832 5000 0 1 0 1234 567 0 0 20 0 40 0 9000';
    expect(parseProcStatTicks(stat)).toBe(1234 + 567);
    expect(() => parseProcStatTicks('nothing here')).toThrow(/Not a \/proc/);
  });
});

describe('battery use from batterystats', () => {
  const out = [
    '  Estimated power use (mAh):',
    '    UID 1000: 0.0262 ( cpu=0 (23s 483ms) sensors=0.0262 (31s 449ms) ) ',
    '    UID u0a197: 0.0259 ( cpu=0 (34s 21ms) sensors=0.0259 (7s 329ms) ) ',
  ].join('\n');

  it('reads the app’s line by its u0a name', () => {
    expect(parseBatteryUse(out, 10_197)).toBe(0.0259);
    expect(parseBatteryUse(out, 1000)).toBe(0.0262);
  });

  it('is undefined for an app that used nothing measurable', () => {
    expect(parseBatteryUse(out, 10_198)).toBeUndefined();
  });
});
