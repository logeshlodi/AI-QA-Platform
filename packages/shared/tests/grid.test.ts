// Unit tests for the cloud grid adapter: reading it from the environment, uploading apps and the
// grid projects.
import { describe, expect, it } from 'vitest';
import {
  appiumGrid,
  gridCredentials,
  gridFromEnv,
  isGridProvider,
  playwrightGrid,
  playwrightGridProjects,
  redactGrid,
  uploadApp,
  type GridTarget,
} from '../src/grid';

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

describe('gridFromEnv', () => {
  it('is undefined without AIQA_GRID, so a local run is unchanged', () => {
    expect(gridFromEnv({})).toBeUndefined();
  });

  it('reads the vendor, the app and the device, with an Android default', () => {
    expect(
      gridFromEnv({ AIQA_GRID: 'browserstack', AIQA_GRID_APP: 'bs://abc', AIQA_GRID_BUILD: 'ci-7' }),
    ).toEqual({
      provider: 'browserstack',
      target: {
        platform: 'Android',
        deviceName: 'Google Pixel 8',
        platformVersion: '14.0',
        app: 'bs://abc',
        build: 'ci-7',
      },
    });
    expect(
      gridFromEnv({ AIQA_GRID: 'lambdatest', AIQA_GRID_APP: 'lt://x', AIQA_GRID_PLATFORM: 'iOS' })?.target,
    ).toMatchObject({ platform: 'iOS', deviceName: 'iPhone 15', platformVersion: '17' });
  });

  it('names what is wrong before anything is sent', () => {
    expect(() => gridFromEnv({ AIQA_GRID: 'kobiton' })).toThrow(/not one of/);
    expect(() => gridFromEnv({ AIQA_GRID: 'saucelabs' })).toThrow(/AIQA_GRID_APP/);
    expect(() =>
      gridFromEnv({ AIQA_GRID: 'saucelabs', AIQA_GRID_APP: 'storage:1', AIQA_GRID_PLATFORM: 'Tizen' }),
    ).toThrow(/Android or iOS/);
  });
});

describe('uploadApp', () => {
  const file = { name: 'app.apk', bytes: new Uint8Array([1, 2, 3]) };
  const answer = (status: number, body: unknown) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it.each([
    [
      'browserstack',
      'https://api-cloud.browserstack.com/app-automate/upload',
      'file',
      { app_url: 'bs://1' },
      'bs://1',
    ],
    [
      'saucelabs',
      'https://api.eu-central-1.saucelabs.com/v1/storage/upload',
      'payload',
      { item: { id: 'u-9' } },
      'storage:u-9',
    ],
    [
      'lambdatest',
      'https://manual-api.lambdatest.com/app/upload/realDevice',
      'appFile',
      { app_url: 'lt://APP1' },
      'lt://APP1',
    ],
  ] as const)(
    '%s: posts the file to its own endpoint and returns the app id',
    async (provider, url, fieldName, body, id) => {
      const calls: { url: string; init: RequestInit }[] = [];
      const fetchImpl = (async (u: string, init: RequestInit) => {
        calls.push({ url: u, init });
        return new Response(JSON.stringify(body), { status: 200 });
      }) as unknown as typeof fetch;
      await expect(
        uploadApp(provider, file, { ...env, SAUCE_REGION: 'eu-central-1' }, fetchImpl),
      ).resolves.toBe(id);
      expect(calls[0]!.url).toBe(url);
      expect((calls[0]!.init.body as FormData).has(fieldName)).toBe(true);
      expect(String((calls[0]!.init.headers as Record<string, string>).Authorization)).toMatch(/^Basic /);
    },
  );

  it('a refused upload says so without repeating the access key', async () => {
    const error = await uploadApp(
      'browserstack',
      file,
      env,
      answer(401, { error: `bad key ${env.BROWSERSTACK_ACCESS_KEY}` }),
    ).catch((e: Error) => e);
    expect(String(error)).toMatch(/upload failed with 401/);
    expect(String(error)).not.toContain(env.BROWSERSTACK_ACCESS_KEY);
  });

  it('an answer without the app id is an error, not an empty id', async () => {
    await expect(uploadApp('lambdatest', file, env, answer(200, {}))).rejects.toThrow(/app_url/);
  });
});

describe('playwrightGridProjects', () => {
  it('adds nothing for a local run or for Sauce Labs (saucectl)', () => {
    expect(playwrightGridProjects('1.65.2', {})).toEqual([]);
    expect(playwrightGridProjects('1.65.2', { ...env, AIQA_GRID: 'saucelabs' })).toEqual([]);
  });

  it('gives each browser its own project, with WebKit on a Mac', () => {
    const projects = playwrightGridProjects('1.65.2', { ...env, AIQA_GRID: 'browserstack' });
    expect(projects.map((p) => p.name)).toEqual(['grid-chromium', 'grid-firefox', 'grid-webkit']);
    const caps = (i: number) =>
      JSON.parse(decodeURIComponent(projects[i]!.connectOptions.wsEndpoint.split('caps=')[1]!));
    expect(caps(0)).toMatchObject({ os: 'Windows', os_version: '11' });
    expect(caps(2)).toMatchObject({ browser: 'playwright-webkit', os: 'OS X', os_version: 'Sonoma' });
  });
});
