/**
 * One adapter for the cloud device grids: BrowserStack, Sauce Labs and LambdaTest. The tests and
 * screen objects stay the same; only where the session is opened, and the vendor's own options,
 * change. Credentials come from the environment (CI secrets), never from a file:
 *
 *   BROWSERSTACK_USERNAME, BROWSERSTACK_ACCESS_KEY
 *   SAUCE_USERNAME, SAUCE_ACCESS_KEY  (SAUCE_REGION: us-west-1 by default, eu-central-1, us-east-4)
 *   LT_USERNAME, LT_ACCESS_KEY
 *
 * Native apps go through Appium (`appiumGrid`): an Appium session on the vendor's hub, with the app
 * uploaded to the vendor first (its id is AIQA_GRID_APP: bs://..., storage:filename=..., lt://...).
 * Web pages go through Playwright (`playwrightGrid`): `connectOptions` for BrowserStack and
 * LambdaTest, which serve Playwright over a WebSocket. Sauce Labs runs Playwright only through its
 * own runner (saucectl), so for it the adapter says so instead of building an endpoint.
 */
export const GRID_PROVIDERS = ['browserstack', 'saucelabs', 'lambdatest'] as const;
export type GridProvider = (typeof GRID_PROVIDERS)[number];

export interface GridCredentials {
  username: string;
  accessKey: string;
}

const CREDENTIAL_VARS: Record<GridProvider, [user: string, key: string]> = {
  browserstack: ['BROWSERSTACK_USERNAME', 'BROWSERSTACK_ACCESS_KEY'],
  saucelabs: ['SAUCE_USERNAME', 'SAUCE_ACCESS_KEY'],
  lambdatest: ['LT_USERNAME', 'LT_ACCESS_KEY'],
};

export function isGridProvider(value: string | undefined): value is GridProvider {
  return GRID_PROVIDERS.includes(value as GridProvider);
}

/** The provider's username and access key from the environment; a clear error naming what is missing. */
export function gridCredentials(
  provider: GridProvider,
  env: NodeJS.ProcessEnv = process.env,
): GridCredentials {
  const [userVar, keyVar] = CREDENTIAL_VARS[provider];
  const username = env[userVar]?.trim();
  const accessKey = env[keyVar]?.trim();
  const missing = [!username && userVar, !accessKey && keyVar].filter(Boolean);
  if (missing.length)
    throw new Error(`${provider}: set ${missing.join(' and ')} (a CI secret or your shell), then run again.`);
  return { username: username!, accessKey: accessKey! };
}

/** What a test run asks the grid for: the device and app, and how the run is named on the vendor's dashboard. */
export interface GridTarget {
  platform: 'Android' | 'iOS';
  /** As the vendor names it, e.g. "Google Pixel 8" or "iPhone 15". */
  deviceName: string;
  /** e.g. "14.0" (Android) or "17" (iOS). */
  platformVersion: string;
  /** The vendor's id of the uploaded app (bs://..., storage:filename=..., lt://...). */
  app: string;
  /** Groups the sessions of one CI run on the dashboard. */
  build: string;
  /** The session's name on the dashboard, usually the test title. */
  name?: string;
  /** Real hardware rather than an emulator or simulator (Sauce Labs and LambdaTest ask; BrowserStack is always real). */
  realDevice?: boolean;
}

/** Where WebdriverIO opens the session, and with which capabilities: spread into `remote({ ... })`. */
export interface AppiumGrid {
  protocol: 'https';
  hostname: string;
  port: 443;
  path: '/wd/hub';
  user: string;
  key: string;
  /** W3C capabilities plus the vendor's options object (bstack:options, sauce:options, lt:options). */
  capabilities: Record<string, unknown>;
}

const SAUCE_REGIONS = new Set(['us-west-1', 'us-east-4', 'eu-central-1']);

/** The Appium session for a target on a provider's grid. */
export function appiumGrid(
  provider: GridProvider,
  target: GridTarget,
  env: NodeJS.ProcessEnv = process.env,
): AppiumGrid {
  const { username, accessKey } = gridCredentials(provider, env);
  const automationName = target.platform === 'iOS' ? 'XCUITest' : 'UiAutomator2';
  const common = {
    platformName: target.platform,
    'appium:automationName': automationName,
    'appium:deviceName': target.deviceName,
    'appium:platformVersion': target.platformVersion,
    'appium:app': target.app,
    // A session is kept for the worker and the app relaunched between tests, as on the emulator.
    'appium:newCommandTimeout': 300,
  };
  const base = { protocol: 'https', port: 443, path: '/wd/hub', user: username, key: accessKey } as const;
  if (provider === 'browserstack')
    return {
      ...base,
      hostname: 'hub.browserstack.com',
      capabilities: {
        ...common,
        'bstack:options': {
          userName: username,
          accessKey,
          projectName: 'AI-QA-Platform',
          buildName: target.build,
          sessionName: target.name,
          // Network logs and the device's own logs, for the evidence a failing test leaves behind.
          networkLogs: true,
          deviceLogs: true,
        },
      },
    };
  if (provider === 'saucelabs') {
    const region = env.SAUCE_REGION?.trim() || 'us-west-1';
    if (!SAUCE_REGIONS.has(region))
      throw new Error(`saucelabs: SAUCE_REGION "${region}" is not one of ${[...SAUCE_REGIONS].join(', ')}.`);
    return {
      ...base,
      hostname: `ondemand.${region}.saucelabs.com`,
      capabilities: {
        ...common,
        // Sauce Labs needs an emulator's or simulator's full name; real devices are matched by name.
        'sauce:options': {
          username,
          accessKey,
          // Mandatory for Appium 2 on Sauce Labs: their current stable Appium.
          appiumVersion: 'stable',
          build: target.build,
          name: target.name,
        },
      },
    };
  }
  return {
    ...base,
    hostname: 'mobile-hub.lambdatest.com',
    capabilities: {
      ...common,
      'lt:options': {
        user: username,
        accessKey,
        build: target.build,
        name: target.name,
        isRealMobile: target.realDevice ?? true,
        network: true,
        devicelog: true,
      },
    },
  };
}

/** A browser on a grid for Playwright: chromium, firefox or webkit, as the project names it. */
export type GridBrowser = 'chromium' | 'firefox' | 'webkit';

export interface PlaywrightGridTarget {
  browser: GridBrowser;
  /** e.g. "Windows 11" or "OS X Sonoma". */
  os: string;
  build: string;
  name?: string;
  /** The local @playwright/test version: the grid runs the same one. */
  playwrightVersion: string;
}

/** `use.connectOptions` for a Playwright project on a provider's grid. */
export function playwrightGrid(
  provider: GridProvider,
  target: PlaywrightGridTarget,
  env: NodeJS.ProcessEnv = process.env,
): { wsEndpoint: string } {
  if (provider === 'saucelabs')
    throw new Error(
      'saucelabs: Playwright runs there through saucectl (its own runner), not a WebSocket: see docs/cloud-grids.md.',
    );
  const { username, accessKey } = gridCredentials(provider, env);
  const caps = (value: object) => encodeURIComponent(JSON.stringify(value));
  if (provider === 'browserstack') {
    const [os, osVersion] = splitOs(target.os);
    const browser = {
      chromium: 'playwright-chromium',
      firefox: 'playwright-firefox',
      webkit: 'playwright-webkit',
    }[target.browser];
    return {
      wsEndpoint: `wss://cdp.browserstack.com/playwright?caps=${caps({
        browser,
        os,
        os_version: osVersion,
        build: target.build,
        name: target.name,
        'browserstack.username': username,
        'browserstack.accessKey': accessKey,
        'client.playwrightVersion': target.playwrightVersion,
      })}`,
    };
  }
  const browserName = { chromium: 'pw-chromium', firefox: 'pw-firefox', webkit: 'pw-webkit' }[target.browser];
  return {
    wsEndpoint: `wss://cdp.lambdatest.com/playwright?capabilities=${caps({
      browserName,
      browserVersion: 'latest',
      'LT:Options': {
        platform: target.os,
        build: target.build,
        name: target.name,
        user: username,
        accessKey,
        playwrightClientVersion: target.playwrightVersion,
      },
    })}`,
  };
}

/** "Windows 11" -> ["Windows", "11"]; "OS X Sonoma" -> ["OS X", "Sonoma"]. */
function splitOs(os: string): [string, string] {
  const at = os.lastIndexOf(' ');
  return at > 0 ? [os.slice(0, at), os.slice(at + 1)] : [os, ''];
}

/** Text safe to print: the access key and any credentials inside URLs or JSON are blanked out. */
export function redactGrid(text: string, credentials: GridCredentials): string {
  const encoded = encodeURIComponent(credentials.accessKey);
  return text.replaceAll(credentials.accessKey, '***').replaceAll(encoded, '***');
}
