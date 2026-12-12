import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { trackConnections } from '../src/shutdown';

/** A server whose requests wait until the test lets them answer. */
async function slowServer() {
  const pending: (() => void)[] = [];
  const server = http.createServer((_req, res) => {
    pending.push(() => res.end('done'));
  });
  const drain = trackConnections(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const released = () => pending.length;
  const release = () => pending.splice(0).forEach((answer) => answer());
  return { server, drain, url, released, release };
}

let close: (() => void) | undefined;
afterEach(() => close?.());

describe('order service: graceful shutdown', () => {
  it('lets a request in flight finish, refuses new connections, then resolves', async () => {
    const s = await slowServer();
    close = () => s.server.close();
    const inFlight = fetch(s.url).then((r) => r.text());
    await expect.poll(s.released).toBe(1);

    const drained = s.drain(10_000);
    await expect(fetch(s.url)).rejects.toThrow();
    s.release();

    expect(await inFlight).toBe('done');
    await drained;
    expect(s.server.listening).toBe(false);
  });

  it('closes a request that does not finish in the grace period, so shutdown is never stuck', async () => {
    const s = await slowServer();
    close = () => s.server.close();
    const inFlight = fetch(s.url).then(
      () => 'answered',
      () => 'cut off',
    );
    await expect.poll(s.released).toBe(1);

    await s.drain(100);

    expect(await inFlight).toBe('cut off');
  });

  it('closes idle keep-alive connections at once rather than waiting out the grace period', async () => {
    const s = await slowServer();
    close = () => s.server.close();
    const agent = new http.Agent({ keepAlive: true });
    const answered = new Promise<string>((resolve) => {
      http.get(s.url, { agent }, (res) => {
        res.setEncoding('utf8');
        let body = '';
        res.on('data', (chunk: string) => (body += chunk));
        res.on('end', () => resolve(body));
      });
    });
    await expect.poll(s.released).toBe(1);
    s.release();
    expect(await answered).toBe('done');

    const started = performance.now();
    await s.drain(10_000);
    expect(performance.now() - started).toBeLessThan(2_000);
    agent.destroy();
  });
});
