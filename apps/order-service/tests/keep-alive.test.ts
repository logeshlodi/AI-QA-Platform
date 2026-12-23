// Unit tests for keeping idle connections open: the client, not the server, closes them.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { keepIdleConnections } from '../src/keep-alive';

const CADDY_IDLE_SECONDS = 120;

describe('keepIdleConnections', () => {
  const server = http.createServer((_req, res) => res.end('ok'));
  afterEach(() => new Promise((resolve) => server.close(resolve)));

  it('tells clients it keeps a connection longer than the proxy in front of it does', async () => {
    keepIdleConnections(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const header = await new Promise<string>((resolve, reject) => {
      const agent = new http.Agent({ keepAlive: true });
      http
        .get({ port, host: '127.0.0.1', agent }, (res) => {
          res.resume();
          res.on('end', () => {
            agent.destroy();
            resolve(String(res.headers['keep-alive']));
          });
        })
        .on('error', reject);
    });
    expect(Number(/timeout=(\d+)/.exec(header)?.[1])).toBeGreaterThan(CADDY_IDLE_SECONDS);
  });
});
