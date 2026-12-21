// The test site's /api/ pass-through, exercised for real on this machine: a stand-in order service
// behind it, reached the way a page on the phone reaches it.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { startTestSite, type TestSite } from '../../src/web';

let site: TestSite | undefined;
let service: http.Server | undefined;
/** What the stand-in service received; it answers with a constant, never with the request. */
let received: string[] = [];
afterEach(async () => {
  received = [];
  await site?.close();
  await new Promise((resolve) => (service ? service.close(resolve) : resolve(undefined)));
});

async function startService(): Promise<string> {
  service = http.createServer((req, res) => {
    received.push(`${req.method} ${req.url}`);
    res.end('ok');
  });
  await new Promise<void>((resolve) => service!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
}

/** Sends the raw path, so a path that `new URL` would rewrite reaches the site as written. */
function get(port: number, rawPath: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: rawPath }, (res) => {
        let body = '';
        res.on('data', (chunk: Buffer) => (body += chunk.toString()));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      })
      .on('error', reject);
  });
}

describe('the test site', () => {
  it('passes /api/ requests on to the order service, with the path and query', async () => {
    site = await startTestSite(undefined, await startService());
    await expect(get(site.port, '/api/v1/orders?page=2')).resolves.toEqual({ status: 200, body: 'ok' });
    expect(received).toEqual(['GET /v1/orders?page=2']);
  });

  it('refuses a path that would name another host', async () => {
    site = await startTestSite(undefined, await startService());
    const answer = await get(site.port, '/api//example.com/steal');
    expect(answer.status).toBe(400);
    expect(received).toEqual([]);
  });
});
