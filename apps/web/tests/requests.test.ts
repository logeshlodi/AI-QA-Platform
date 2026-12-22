// Unit tests for the store of change requests waiting for an admin.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addRequest, type ChangeRequest, listRequests, takeRequest } from '../src/lib/requests';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-requests-'));
const file = path.join(dir, 'change-requests.json');
const request = (id: string): ChangeRequest => ({
  id,
  tool: 'quarantine_test',
  input: { testId: 'cart-reload', reason: 'Asked for in the chat' },
  requestedBy: 'Dashboard Viewer',
  requesterSub: 'viewer-sub',
  at: '2026-12-07T04:00:00.000Z',
});

afterEach(() => fs.rmSync(file, { force: true }));

describe('change requests waiting for an admin', () => {
  it('starts empty, and a missing or broken file reads as empty', () => {
    expect(listRequests(file)).toEqual([]);
    fs.writeFileSync(file, '{ not json');
    expect(listRequests(file)).toEqual([]);
  });

  it('keeps the first of two sends of the same request', () => {
    expect(addRequest(request('a'), file)).toBe('added');
    expect(addRequest({ ...request('a'), requestedBy: 'Someone else' }, file)).toBe('already');
    expect(listRequests(file)).toEqual([request('a')]);
  });

  it('takes a request off the list once', () => {
    addRequest(request('a'), file);
    addRequest(request('b'), file);
    expect(takeRequest('a', file)?.id).toBe('a');
    expect(takeRequest('a', file)).toBeUndefined();
    expect(listRequests(file).map((r) => r.id)).toEqual(['b']);
  });

  it('refuses anything but a quarantine of a valid test', () => {
    expect(() =>
      addRequest({ ...request('c'), tool: 'delete_everything' as 'quarantine_test' }, file),
    ).toThrow();
    expect(() => addRequest({ ...request('d'), input: { testId: '', reason: 'x' } }, file)).toThrow();
    expect(listRequests(file)).toEqual([]);
  });
});
