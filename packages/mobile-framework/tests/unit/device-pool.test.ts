import { describe, expect, it } from 'vitest';
import { APPS, parsePackageInfo } from '../../src/apps';
import { androidCapabilities, deviceSlot } from '../../src/capabilities';
import { mobileConfig } from '../../src/config';
import { emulatorArgs, emulatorPort } from '../../src/emulator';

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
