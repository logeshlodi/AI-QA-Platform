// The fetch for slow local models: what it sends and returns, and that only the caller's signal ends it.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patientFetch } from '../src/providers/patient-fetch';

describe('patientFetch', () => {
  let url = '';
  const server = http.createServer((req, res) => {
    if (req.url === '/silent') return; // Never answers, as a model that is still thinking.
    if (req.url === '/empty') return void res.writeHead(204).end();
    let body = '';
    req.on('data', (part) => (body += part));
    req.on('end', () => {
      res.writeHead(req.url === '/wrong' ? 404 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ method: req.method, type: req.headers['content-type'], body }));
    });
  });

  beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it('sends the method, headers and body, and gives the reply back', async () => {
    const reply = await patientFetch(`${url}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"prompt":"नमस्ते"}',
    });
    expect(reply.ok).toBe(true);
    expect(reply.headers.get('content-type')).toBe('application/json');
    expect(await reply.json()).toEqual({
      method: 'POST',
      type: 'application/json',
      body: '{"prompt":"नमस्ते"}',
    });
  });

  it('gives an error status and an empty reply as they are', async () => {
    expect((await patientFetch(new URL('/wrong', url))).status).toBe(404);
    const empty = await patientFetch(`${url}/empty`);
    expect([empty.status, await empty.text()]).toEqual([204, '']);
  });

  it("ends with the caller's timeout, named as one", async () => {
    const waiting = patientFetch(`${url}/silent`, { signal: AbortSignal.timeout(50) });
    await expect(waiting).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('fails when nothing listens', async () => {
    await expect(patientFetch('http://127.0.0.1:1/api/chat')).rejects.toThrow(/ECONNREFUSED/);
  });
});
