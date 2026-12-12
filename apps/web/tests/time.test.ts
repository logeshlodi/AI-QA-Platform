import { afterEach, describe, expect, it, vi } from 'vitest';
import { shortLabel } from '../src/lib/labels';
import { openSession, SESSION_HOURS, sealSession } from '../src/lib/session';

// Time-based checks: the dashboard's times must not depend on the time zone of the machine that
// renders them, nor shift when clocks change for daylight saving, and a session must end when its
// hours are up. The clock is set by the test, never read from the machine.

const SECRET = 'unit-test-session-secret-0123456789abcdef';
const viewer = { sub: 'u1', name: 'Dashboard Viewer', roles: ['dashboard-viewer'] };
const machineZone = process.env.TZ;

afterEach(() => {
  vi.useRealTimers();
  // Node reads TZ again whenever it changes, so each test can render as if on another machine.
  if (machineZone === undefined) delete process.env.TZ;
  else process.env.TZ = machineZone;
});

describe('time zones and daylight saving', () => {
  it('labels a run with the same UTC time whatever the time zone of the machine', () => {
    const labels = ['Asia/Calcutta', 'America/New_York', 'Pacific/Chatham', 'UTC'].map((zone) => {
      process.env.TZ = zone;
      return shortLabel('2026-11-22T23:45:00.000Z');
    });
    expect(new Set(labels)).toEqual(new Set(['22 Nov 23:45']));
  });

  it('keeps runs on either side of a daylight saving change an hour apart, in order', () => {
    // New York moved its clocks forward at 07:00 UTC on 8 March 2026, and London at 01:00 UTC on
    // 29 March. Local labels would show a gap of two hours, or none; UTC ones show the real hour.
    process.env.TZ = 'America/New_York';
    expect([shortLabel('2026-03-08T06:30:00Z'), shortLabel('2026-03-08T07:30:00Z')]).toEqual([
      '8 Mar 06:30',
      '8 Mar 07:30',
    ]);
    process.env.TZ = 'Europe/London';
    expect([shortLabel('2026-03-29T00:30:00Z'), shortLabel('2026-03-29T01:30:00Z')]).toEqual([
      '29 Mar 00:30',
      '29 Mar 01:30',
    ]);
  });
});

describe('a session against a clock the test controls', () => {
  it(`is open until ${SESSION_HOURS} hours have passed, and closed after`, async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T09:00:00Z'));
    const token = await sealSession(viewer, SECRET);

    vi.setSystemTime(new Date(Date.parse('2026-12-12T09:00:00Z') + SESSION_HOURS * 3_600_000 - 60_000));
    expect(await openSession(token, SECRET)).toMatchObject(viewer);

    vi.setSystemTime(new Date(Date.parse('2026-12-12T09:00:00Z') + SESSION_HOURS * 3_600_000 + 1_000));
    expect(await openSession(token, SECRET)).toBeUndefined();
  });
});
