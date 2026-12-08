import { describe, expect, it } from 'vitest';
import {
  appiumGrid,
  gridCredentials,
  isGridProvider,
  playwrightGrid,
  redactGrid,
  type GridTarget,
} from '../../src/grid';

// Fake, made-up credentials: the adapter only arranges them, nothing is sent anywhere.
const env = {
  BROWSERSTACK_USERNAME: 'bs-user',
  BROWSERSTACK_ACCESS_KEY: 'bs-key/+=',
  SAUCE_USERNAME: 'sauce-user',
  SAUCE_ACCESS_KEY: 'sauce-key',
  LT_USERNAME: 'lt-user',
  LT_ACCESS_KEY: 'lt-key',
};

const android: GridTarget = {
  platform: 'Android',
  deviceName: 'Google Pixel 8',
  platformVersion: '14.0',
  app: 'bs://abc123',
  build: 'ci-42',
  name: 'logs in',
};

const decode = (wsEndpoint: string, param: string) =>
  JSON.parse(decodeURIComponent(new URL(wsEndpoint).searchParams.get(param) ?? '{}')) as Record<
    string,
    unknown
  >;

describe('cloud grid adapter', () => {
  it('knows the three providers', () => {
    expect(['browserstack', 'saucelabs', 'lambdatest'].every(isGridProvider)).toBe(true);
    expect(isGridProvider('local')).toBe(false);
  });

  it('names the missing variables instead of failing on the vendor side', () => {
    expect(() => gridCredentials('saucelabs', { SAUCE_USERNAME: 'u' })).toThrow('set SAUCE_ACCESS_KEY');
    expect(() => gridCredentials('lambdatest', {})).toThrow('set LT_USERNAME and LT_ACCESS_KEY');
  });

  it('opens Appium sessions on each vendor hub with the same W3C capabilities', () => {
    const bs = appiumGrid('browserstack', android, env);
    const sauce = appiumGrid('saucelabs', { ...android, app: 'storage:filename=app.apk' }, env);
    const lt = appiumGrid('lambdatest', { ...android, app: 'lt://APP1' }, env);
    expect([bs.hostname, sauce.hostname, lt.hostname]).toEqual([
      'hub.browserstack.com',
      'ondemand.us-west-1.saucelabs.com',
      'mobile-hub.lambdatest.com',
    ]);
    for (const grid of [bs, sauce, lt]) {
      expect(grid).toMatchObject({ protocol: 'https', port: 443, path: '/wd/hub' });
      expect(grid.capabilities).toMatchObject({
        platformName: 'Android',
        'appium:automationName': 'UiAutomator2',
        'appium:deviceName': 'Google Pixel 8',
      });
    }
    expect(bs.capabilities['bstack:options']).toMatchObject({ userName: 'bs-user', buildName: 'ci-42' });
    expect(sauce.capabilities['sauce:options']).toMatchObject({
      username: 'sauce-user',
      appiumVersion: 'stable',
    });
    expect(lt.capabilities['lt:options']).toMatchObject({ user: 'lt-user', isRealMobile: true });
  });

  it('drives iOS through XCUITest, and takes a Sauce Labs region from the environment', () => {
    const ios = appiumGrid(
      'saucelabs',
      { ...android, platform: 'iOS', deviceName: 'iPhone 15' },
      {
        ...env,
        SAUCE_REGION: 'eu-central-1',
      },
    );
    expect(ios.hostname).toBe('ondemand.eu-central-1.saucelabs.com');
    expect(ios.capabilities['appium:automationName']).toBe('XCUITest');
    expect(() => appiumGrid('saucelabs', android, { ...env, SAUCE_REGION: 'mars-1' })).toThrow(
      'SAUCE_REGION',
    );
  });

  it('builds Playwright WebSocket endpoints for BrowserStack and LambdaTest, and says Sauce Labs uses saucectl', () => {
    const target = {
      browser: 'webkit',
      os: 'OS X Sonoma',
      build: 'ci-42',
      playwrightVersion: '1.65.2',
    } as const;
    const bs = playwrightGrid('browserstack', target, env).wsEndpoint;
    expect(bs.startsWith('wss://cdp.browserstack.com/playwright?caps=')).toBe(true);
    expect(decode(bs, 'caps')).toMatchObject({
      browser: 'playwright-webkit',
      os: 'OS X',
      os_version: 'Sonoma',
    });
    const lt = playwrightGrid(
      'lambdatest',
      { ...target, browser: 'firefox', os: 'Windows 11' },
      env,
    ).wsEndpoint;
    expect(decode(lt, 'capabilities')).toMatchObject({
      browserName: 'pw-firefox',
      'LT:Options': { platform: 'Windows 11', playwrightClientVersion: '1.65.2' },
    });
    expect(() => playwrightGrid('saucelabs', target, env)).toThrow('saucectl');
  });

  it('never prints the access key, plain or inside an encoded endpoint', () => {
    const creds = gridCredentials('browserstack', env);
    const endpoint = playwrightGrid(
      'browserstack',
      { browser: 'chromium', os: 'Windows 11', build: 'b', playwrightVersion: '1.65.2' },
      env,
    ).wsEndpoint;
    const shown = redactGrid(`${endpoint} ${JSON.stringify(creds)}`, creds);
    expect(shown).not.toContain('bs-key');
    expect(shown).not.toContain(encodeURIComponent('bs-key/+='));
  });
});
