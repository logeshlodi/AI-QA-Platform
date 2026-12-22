// Unit tests for page cursors, which round-trip the last order of a page.
import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from '../src/db';

describe('page cursors', () => {
  it('round-trip the last order of a page', () => {
    const at = '2026-12-07T10:00:00.123Z';
    const id = '0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11';
    expect(decodeCursor(encodeCursor(at, id))).toEqual({ createdAt: at, id, oldestFirst: false });
  });
  it('keep the microseconds Postgres stores, which a JavaScript Date would cut off', () => {
    const at = '2026-12-13T13:52:33.775123Z';
    const id = '0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11';
    expect(decodeCursor(encodeCursor(at, id))?.createdAt).toBe(at);
  });
  it('remember which way the list runs, so a cursor cannot be followed the other way', () => {
    const at = '2026-12-07T10:00:00.123Z';
    const id = '0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11';
    expect(decodeCursor(encodeCursor(at, id, true))).toEqual({ createdAt: at, id, oldestFirst: true });
  });
  it('refuse anything this service did not write', () => {
    expect(decodeCursor('garbage')).toBeUndefined();
    expect(
      decodeCursor(Buffer.from('2026-12-07T10:00:00Z|not-a-uuid').toString('base64url')),
    ).toBeUndefined();
    expect(
      decodeCursor(Buffer.from('soon|0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11').toString('base64url')),
    ).toBeUndefined();
    expect(
      decodeCursor(
        Buffer.from('2026-12-07T10:00:00Z|0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11|x').toString('base64url'),
      ),
    ).toBeUndefined();
  });
});
