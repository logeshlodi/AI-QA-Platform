import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import type { Browser } from 'webdriverio';
import { reversePort } from './web';

/**
 * A recording proxy for the app's own network traffic. The device is pointed at it (Android's
 * global HTTP proxy, through `adb reverse`), and it passes every connection on unchanged while
 * noting where it went:
 *
 *  - HTTPS arrives as a CONNECT to host:443: the proxy sees the host, never the content, because it
 *    does not decrypt (no certificate is installed on the device, so the app's TLS stays intact);
 *  - plain HTTP arrives as a full request: method, host and path are all visible, which is exactly
 *    the problem the test looks for (MASVS-NETWORK-1: data in transit is encrypted).
 *
 * It listens on 127.0.0.1 only and lives for one test.
 */

export interface TrafficRecord {
  kind: 'tls' | 'cleartext';
  host: string;
  port: number;
  method?: string;
  path?: string;
  /** Bytes the device sent and received on this connection, counted as they pass. */
  bytesSent: number;
  bytesReceived: number;
}

export interface TrafficRecorder {
  port: number;
  records: TrafficRecord[];
  close(): Promise<void>;
}

export async function startTrafficRecorder(): Promise<TrafficRecorder> {
  const records: TrafficRecord[] = [];
  const sockets = new Set<net.Socket>();

  const server = http.createServer((req, res) => {
    // A proxied plain-HTTP request carries the absolute URL: http://host:port/path.
    let target: URL;
    try {
      target = new URL(req.url ?? '');
    } catch {
      res.writeHead(400).end('absolute URL expected');
      return;
    }
    const record: TrafficRecord = {
      kind: 'cleartext',
      host: target.hostname,
      port: Number(target.port || 80),
      method: req.method,
      path: target.pathname,
      bytesSent: 0,
      bytesReceived: 0,
    };
    records.push(record);
    req.on('data', (chunk: Buffer) => (record.bytesSent += chunk.length));
    const upstream = http.request(target, { method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    });
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  });

  server.on('connect', (req: http.IncomingMessage, client: net.Socket, head: Buffer) => {
    const [host = '', port = '443'] = (req.url ?? '').split(':');
    const record: TrafficRecord = { kind: 'tls', host, port: Number(port), bytesSent: 0, bytesReceived: 0 };
    records.push(record);
    client.on('data', (chunk: Buffer) => (record.bytesSent += chunk.length));
    const upstream = net.connect(Number(port), host, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.on('data', (chunk: Buffer) => (record.bytesReceived += chunk.length));
      upstream.pipe(client);
      client.pipe(upstream);
    });
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      // A closed tab or a refused host ends the tunnel; the other side is closed with it.
      socket.on('error', () => {
        client.destroy();
        upstream.destroy();
      });
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    records,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export interface TrafficSummary {
  /** Every host contacted, each once, in the order first seen. */
  hosts: string[];
  /** Requests sent unencrypted, as "GET host/path". */
  cleartext: string[];
  /** Everything downloaded and uploaded, in bytes (TLS overhead included, as the user pays for it). */
  bytesReceived: number;
  bytesSent: number;
}

export function summarizeTraffic(records: TrafficRecord[]): TrafficSummary {
  return {
    hosts: [...new Set(records.map((r) => r.host))],
    cleartext: records
      .filter((r) => r.kind === 'cleartext')
      .map((r) => `${r.method ?? '?'} ${r.host}${r.path ?? ''}`),
    bytesReceived: records.reduce((sum, r) => sum + r.bytesReceived, 0),
    bytesSent: records.reduce((sum, r) => sum + r.bytesSent, 0),
  };
}

/**
 * Android's own background traffic, which reaches the recorder because the global proxy covers the
 * whole phone, not one app. Setting the proxy makes Android check the network again, and that check
 * is a plain-HTTP request by design (seen on the emulator, 15 Dec: GET
 * connectivitycheck.gstatic.com/generate_204). Google Play services also checks in with
 * android.googleapis.com whenever it likes. Neither comes from the app, so neither should fail it.
 * Each entry is a host, or a host and path for hosts that apps also use (www.google.com).
 */
const PHONE_OWN_TRAFFIC: { host: string; paths?: string[] }[] = [
  { host: 'connectivitycheck.gstatic.com' },
  { host: 'www.google.com', paths: ['/gen_204', '/generate_204'] },
  { host: 'play.googleapis.com', paths: ['/generate_204'] },
  { host: 'android.googleapis.com' },
];

function isPhoneOwnTraffic(record: TrafficRecord): boolean {
  return PHONE_OWN_TRAFFIC.some(
    (rule) =>
      rule.host === record.host &&
      // A path is only known for plain HTTP; a TLS tunnel to a host with listed paths stays the app's.
      (!rule.paths || (record.path !== undefined && rule.paths.includes(record.path))),
  );
}

/**
 * Waits until the phone has gone quiet on the recorder: no new connection for `quiet` ms, after at
 * least `atLeast` ms. Pointing the phone at a new proxy makes Android check the network again at
 * once, over plain HTTP and over HTTPS to www.google.com (seen on the emulator, 15 Dec), and the
 * HTTPS check cannot be told apart from an app's request by its host alone. A test that waits here
 * before it starts measuring leaves that check out. It gives up waiting after `atMost` ms, so a
 * phone that never goes quiet only makes the measurement noisier, never hangs the test.
 */
export async function waitForQuiet(
  recorder: TrafficRecorder,
  { quiet = 3_000, atLeast = 5_000, atMost = 20_000 } = {},
): Promise<void> {
  const start = Date.now();
  let count = recorder.records.length;
  let lastChange = start;
  for (;;) {
    const now = Date.now();
    if (recorder.records.length !== count) {
      count = recorder.records.length;
      lastChange = now;
    }
    if ((now - start >= atLeast && now - lastChange >= quiet) || now - start >= atMost) return;
    await delay(250);
  }
}

/**
 * Splits what the recorder saw into the app's traffic and Android's own background traffic, so a
 * test judges the app alone and can still attach what the phone sent beside it.
 */
export function splitPhoneTraffic(records: TrafficRecord[]): {
  app: TrafficRecord[];
  phone: TrafficRecord[];
} {
  return {
    app: records.filter((r) => !isPhoneOwnTraffic(r)),
    phone: records.filter(isPhoneOwnTraffic),
  };
}

/** Hosts outside the expected ones: an exact name, or a suffix starting with a dot (".webdriver.io"). */
export function unexpectedHosts(hosts: string[], expected: string[]): string[] {
  return hosts.filter(
    (host) =>
      !expected.some((e) => (e.startsWith('.') ? host === e.slice(1) || host.endsWith(e) : host === e)),
  );
}

/**
 * Points the device at the recorder: `adb reverse` makes 127.0.0.1:<port> on the device reach this
 * machine (emulator or USB phone alike), and Android's global proxy sends apps' traffic there.
 * Returns the undo; ":0" is how Android clears the global proxy.
 */
export async function routeDeviceThrough(driver: Browser, port: number): Promise<() => Promise<void>> {
  // The session reports which device it is on, so a pool worker routes its own device only.
  const udid = (driver.capabilities as { deviceUDID?: string }).deviceUDID;
  const unreverse = reversePort(port, udid);
  await driver.execute('mobile: shell', {
    command: 'settings',
    args: ['put', 'global', 'http_proxy', `127.0.0.1:${port}`],
  });
  return async () => {
    await driver.execute('mobile: shell', {
      command: 'settings',
      args: ['put', 'global', 'http_proxy', ':0'],
    });
    unreverse();
  };
}
