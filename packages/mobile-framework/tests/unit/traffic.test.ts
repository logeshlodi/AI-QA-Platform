// Unit tests for the traffic recorder, run for real against a local site over HTTP and a CONNECT
// tunnel.
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  startTrafficRecorder,
  splitPhoneTraffic,
  summarizeTraffic,
  unexpectedHosts,
  type TrafficRecorder,
} from '../../src/traffic';

// The recorder is exercised for real on this machine: a local site behind it, reached once as plain
// HTTP and once through a CONNECT tunnel, as a phone's browser would.

let recorder: TrafficRecorder | undefined;
let site: http.Server | undefined;
afterEach(async () => {
  await recorder?.close();
  await new Promise((resolve) => (site ? site.close(resolve) : resolve(undefined)));
});

async function startSite(): Promise<number> {
  site = http.createServer((_req, res) => res.end('hello'));
  await new Promise<void>((resolve) => site!.listen(0, '127.0.0.1', resolve));
  return (site.address() as AddressInfo).port;
}

describe('the traffic recorder', () => {
  it('passes plain HTTP on and records it as cleartext, with the path', async () => {
    const sitePort = await startSite();
    recorder = await startTrafficRecorder();
    const body = await new Promise<string>((resolve, reject) => {
      http
        .get(
          { host: '127.0.0.1', port: recorder!.port, path: `http://127.0.0.1:${sitePort}/login?u=1` },
          (res) => {
            let text = '';
            res.on('data', (c: Buffer) => (text += c.toString()));
            res.on('end', () => resolve(text));
          },
        )
        .on('error', reject);
    });
    expect(body).toBe('hello');
    expect(summarizeTraffic(recorder.records).cleartext).toEqual(['GET 127.0.0.1/login']);
  });

  it('tunnels CONNECT without reading it, recording only the host', async () => {
    const sitePort = await startSite();
    recorder = await startTrafficRecorder();
    const reply = await new Promise<string>((resolve, reject) => {
      const socket = net.connect(recorder!.port, '127.0.0.1', () => {
        socket.write(`CONNECT 127.0.0.1:${sitePort} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`);
      });
      let text = '';
      socket.on('data', (chunk: Buffer) => {
        text += chunk.toString();
        if (text.includes('Connection Established') && !text.includes('GET sent')) {
          text += 'GET sent';
          socket.write('GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
        }
      });
      socket.on('end', () => resolve(text));
      socket.on('error', reject);
    });
    expect(reply).toContain('hello');
    expect(recorder.records).toMatchObject([{ kind: 'tls', host: '127.0.0.1', port: sitePort }]);
    expect(recorder.records[0]!.bytesReceived).toBeGreaterThan(0);
    expect(summarizeTraffic(recorder.records)).toMatchObject({ hosts: ['127.0.0.1'], cleartext: [] });
  });
});

describe('which hosts are expected', () => {
  it('takes an exact name, or a leading-dot suffix that also matches the bare domain', () => {
    expect(
      unexpectedHosts(['webdriver.io', 'cdn.webdriver.io', 'evil-webdriver.io', 'x.com'], ['.webdriver.io']),
    ).toEqual(['evil-webdriver.io', 'x.com']);
    expect(unexpectedHosts(['api.example.com'], ['api.example.com'])).toEqual([]);
  });
});

describe("telling the phone's own traffic from the app's", () => {
  const record = (host: string, path?: string) => ({
    kind: path === undefined ? ('tls' as const) : ('cleartext' as const),
    host,
    port: path === undefined ? 443 : 80,
    ...(path === undefined ? {} : { method: 'GET', path }),
    bytesSent: 0,
    bytesReceived: 0,
  });

  it("sets aside Android's network check and Play services, and keeps everything else", () => {
    const { app, phone } = splitPhoneTraffic([
      record('connectivitycheck.gstatic.com', '/generate_204'),
      record('android.googleapis.com'),
      record('www.google.com', '/gen_204'),
      record('webdriver.io'),
    ]);
    expect(phone.map((r) => r.host)).toEqual([
      'connectivitycheck.gstatic.com',
      'android.googleapis.com',
      'www.google.com',
    ]);
    expect(app.map((r) => r.host)).toEqual(['webdriver.io']);
  });

  it("keeps a request to a shared host on any other path as the app's", () => {
    const { app } = splitPhoneTraffic([record('www.google.com', '/search'), record('www.google.com')]);
    expect(app).toHaveLength(2);
  });
});
