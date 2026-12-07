import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { formatTraceSummary, readTraceSummary, summariseTrace } from '../src/trace/summary';
import { readZip } from '../src/trace/zip';

/** A minimal zip writer for the test: the first file stored, the others deflated. */
function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  Object.entries(files).forEach(([name, text], i) => {
    const raw = Buffer.from(text);
    const method = i === 0 ? 0 : 8;
    const data = method === 0 ? raw : deflateRawSync(raw);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  });
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const TRACE = [
  { type: 'context-options' },
  {
    type: 'before',
    callId: 'c1',
    class: 'Frame',
    method: 'goto',
    title: 'Navigate to "/inventory.html"',
    params: { url: '/inventory.html' },
  },
  { type: 'after', callId: 'c1' },
  {
    type: 'before',
    callId: 'c2',
    apiName: 'locator.click',
    params: { selector: 'internal:role=button[name="Checkout"i]' },
  },
  {
    type: 'after',
    callId: 'c2',
    error: { error: { message: 'TimeoutError: locator.click: Timeout 10000ms exceeded.\nCall log: ...' } },
  },
  {
    type: 'console',
    messageType: 'error',
    text: 'Failed to load resource: the server responded with a status of 500',
  },
  { type: 'console', messageType: 'log', text: 'not an error' },
]
  .map((e) => JSON.stringify(e))
  .join('\n');

const NETWORK = [
  {
    type: 'resource-snapshot',
    snapshot: { request: { method: 'GET', url: 'https://shop/api/cart' }, response: { status: 500 } },
  },
  {
    type: 'resource-snapshot',
    snapshot: { request: { method: 'GET', url: 'https://shop/app.js' }, response: { status: 200 } },
  },
  {
    type: 'resource-snapshot',
    snapshot: {
      request: { method: 'GET', url: 'https://cdn/x.js' },
      response: { status: -1, _failureText: 'net::ERR_NAME_NOT_RESOLVED' },
    },
  },
]
  .map((e) => JSON.stringify(e))
  .join('\n');

describe('trace summary', () => {
  it('reads stored and deflated files from a zip', () => {
    const files = readZip(zip({ 'a.txt': 'stored', 'b.txt': 'deflated text '.repeat(20) }));
    expect(files.get('a.txt')!.toString()).toBe('stored');
    expect(files.get('b.txt')!.toString()).toBe('deflated text '.repeat(20));
    expect(() => readZip(Buffer.from('not a zip at all, nowhere near 22 bytes long'))).toThrow(/not a zip/);
  });

  it('names the failing action, the steps before it, console errors and failed requests', () => {
    const t = summariseTrace(TRACE, NETWORK);
    expect(t.actions).toBe(2);
    expect(t.failedAction).toEqual({
      name: 'locator.click',
      target: 'internal:role=button[name="Checkout"i]',
      error: 'TimeoutError: locator.click: Timeout 10000ms exceeded.',
    });
    expect(t.lastActions).toEqual(['Navigate to "/inventory.html"', 'locator.click']);
    expect(t.consoleErrors).toEqual(['Failed to load resource: the server responded with a status of 500']);
    expect(t.failedRequests).toEqual([
      { method: 'GET', url: 'https://shop/api/cart', status: 500 },
      { method: 'GET', url: 'https://cdn/x.js', status: 'net::ERR_NAME_NOT_RESOLVED' },
    ]);
    expect(formatTraceSummary(t)[0]).toBe(
      'failed at: locator.click internal:role=button[name="Checkout"i]: TimeoutError: locator.click: Timeout 10000ms exceeded.',
    );
  });

  it('reads a trace.zip from disk, and gives nothing for a missing or broken file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-trace-'));
    const file = path.join(dir, 'trace.zip');
    fs.writeFileSync(file, zip({ 'trace.trace': TRACE, 'trace.network': NETWORK, 'resources/x.png': '' }));
    expect(readTraceSummary(file)?.failedAction?.name).toBe('locator.click');
    expect(readTraceSummary(path.join(dir, 'gone.zip'))).toBeUndefined();
    fs.writeFileSync(file, 'broken');
    expect(readTraceSummary(file)).toBeUndefined();
  });
});
