import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { androidEnv, findSdk, sdkTools } from './android-sdk';
import { PACKAGE_DIR, type MobileConfig } from './config';

/**
 * Mobile web: a small page served from this machine and opened in Chrome on the device.
 *
 * The server listens on 127.0.0.1 only (no firewall prompt, nothing exposed to the network), and
 * `adb reverse` makes the same port on the device lead to it, so Chrome opens
 * http://127.0.0.1:<port>/ as if the page were on the phone.
 */

export const SITE_DIR = path.join(PACKAGE_DIR, 'fixtures', 'web');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

export interface TestSite {
  port: number;
  /** The address Chrome on the device opens. */
  url: string;
  close(): Promise<void>;
}

/**
 * Serves `dir` on 127.0.0.1, a free port. Only files inside `dir`; anything else is a 404.
 *
 * With `api`, requests under /api/ are passed on to that address (our order service), so a page can
 * call it from the same origin: the service sends no CORS headers, and the device reaches only this
 * one reversed port.
 */
export async function startTestSite(dir = SITE_DIR, api?: string): Promise<TestSite> {
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    if (api && req.url?.startsWith('/api/')) {
      // Only the path comes from the request; the host and port are the order service's. Resolving
      // the path as a URL would let `/api//other.host/x` send the request somewhere else.
      const upstreamPath = req.url.slice('/api'.length);
      if (upstreamPath.startsWith('//')) {
        res.writeHead(400).end('a path is expected after /api');
        return;
      }
      const service = new URL(api);
      const upstream = http.request(
        {
          protocol: service.protocol,
          hostname: service.hostname,
          port: service.port,
          path: upstreamPath,
          method: req.method,
          headers: { 'content-type': req.headers['content-type'] ?? 'application/json' },
        },
        (answer) => {
          res.writeHead(answer.statusCode ?? 502, {
            'content-type': answer.headers['content-type'] ?? 'text/plain',
          });
          answer.pipe(res);
        },
      );
      upstream.on('error', (error) => res.writeHead(502).end(`order service: ${error.message}`));
      req.pipe(upstream);
      return;
    }
    const name = decodeURIComponent((req.url ?? '/').split('?')[0]!);
    const file = path.resolve(root, `.${name.endsWith('/') ? `${name}index.html` : name}`);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    url: `http://127.0.0.1:${port}/`,
    // Chrome keeps connections open; drop them, or close() waits for them forever.
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function adb(args: string[], udid?: string): string {
  const sdk = findSdk();
  if (!sdk) throw new Error('No Android SDK: run pnpm mobile doctor');
  return execFileSync(sdkTools(sdk).adb, [...(udid ? ['-s', udid] : []), ...args], {
    encoding: 'utf8',
    env: androidEnv(),
  });
}

/** Makes `port` on the device lead to the same port on this machine; returns the undo. */
export function reversePort(port: number, udid?: string): () => void {
  adb(['reverse', `tcp:${port}`, `tcp:${port}`], udid);
  return () => {
    try {
      adb(['reverse', '--remove', `tcp:${port}`], udid);
    } catch {
      // The device may already be gone; nothing to undo then.
    }
  };
}

/**
 * Chromedriver passes Chrome its flags (no welcome screens, remote debugging) through a command-line
 * file, which Chrome on an unrooted device reads only when it is the "debug app". Without this, a
 * fresh device shows Chrome's welcome screen and no page ever loads.
 */
export function prepareChrome(udid?: string): void {
  adb(['shell', 'am', 'set-debug-app', '--persistent', 'com.android.chrome'], udid);
  adb(['shell', 'am', 'force-stop', 'com.android.chrome'], udid);
}

/**
 * Chrome draws with Vulkan when the device offers it, and the emulator's Vulkan is software
 * (SwiftShader). On the GitHub runner Chrome's graphics process sometimes stopped a few seconds after
 * it set Vulkan up (15 Dec): when that happened mid-test, Chromedriver lost the page ("Unable to
 * receive message from renderer"), and at the start of a session Chrome was "not reachable". With
 * Vulkan off Chrome draws with OpenGL, as the rest of the phone already does. Every way the tests
 * open Chrome passes these.
 */
export const CHROME_GRAPHICS_ARGS: readonly string[] = ['--disable-features=Vulkan'];

/** A Chrome session on the device: no app, the browser itself, driven through Chromedriver. */
export function chromeCapabilities(config: MobileConfig): Record<string, unknown> {
  return {
    platformName: 'Android',
    browserName: 'Chrome',
    'appium:automationName': 'UiAutomator2',
    ...(config.udid ? { 'appium:udid': config.udid } : { 'appium:avd': config.avd }),
    'appium:avdLaunchTimeout': config.bootTimeoutMs,
    'appium:avdReadyTimeout': config.bootTimeoutMs,
    'appium:newCommandTimeout': 300,
    'appium:chromedriverExecutableDir': config.chromedriverDir,
    // WebdriverIO 10 drives a session over WebDriver BiDi when it can, and its url() then waits for
    // the navigation's network event. Chromedriver 113 behind Appium never sends one, so every
    // navigation timed out ("no request payload was received"). Classic WebDriver here.
    'wdio:enforceWebDriverClassic': true,
    // Chrome's welcome screens would sit over the page on a fresh device.
    'appium:chromeOptions': {
      args: ['--disable-fre', '--no-first-run', '--no-default-browser-check', ...CHROME_GRAPHICS_ARGS],
    },
  };
}
