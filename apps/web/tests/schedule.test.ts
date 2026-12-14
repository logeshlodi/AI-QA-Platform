import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { localTimeText, nextRunAt, NIGHTLY_CI, sessionNotice, untilText } from '../src/lib/schedule';

// The schedule and session-expiry rules behind NextNightly and SessionTimer. The same rules are
// checked in the browser under Playwright's clock (tests/e2e/clock.spec.ts).

describe('nextRunAt', () => {
  it("is today's run while it is still to come, else tomorrow's", () => {
    expect(nextRunAt(new Date('2026-12-14T00:00:00Z'), NIGHTLY_CI).toISOString()).toBe(
      '2026-12-14T01:30:00.000Z',
    );
    expect(nextRunAt(new Date('2026-12-14T01:30:00Z'), NIGHTLY_CI).toISOString()).toBe(
      '2026-12-15T01:30:00.000Z',
    );
    expect(nextRunAt(new Date('2026-12-31T23:59:00Z'), NIGHTLY_CI).toISOString()).toBe(
      '2027-01-01T01:30:00.000Z',
    );
  });

  it('stays 01:30 UTC across a daylight saving change; only the local time moves', () => {
    const before = nextRunAt(new Date('2027-03-26T12:00:00Z'), NIGHTLY_CI);
    const after = nextRunAt(new Date('2027-03-27T12:00:00Z'), NIGHTLY_CI);
    expect(after.getTime() - before.getTime()).toBe(24 * 60 * 60_000);
    expect(localTimeText(before, 'Europe/London')).toBe('Sat 27 Mar, 01:30 GMT');
    expect(localTimeText(after, 'Europe/London')).toBe('Sun 28 Mar, 02:30 BST');
  });

  it('matches the cron of the nightly CI run', () => {
    const ci = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
    const [minute, hour] = /cron: '(\d+) (\d+) \* \* \*'/.exec(ci)!.slice(1).map(Number);
    expect({ utcHour: hour, utcMinute: minute }).toEqual(NIGHTLY_CI);
  });
});

describe('untilText and sessionNotice', () => {
  it('says how long in hours and minutes, never "0 min"', () => {
    expect(untilText(13.5 * 3_600_000)).toBe('13 h 30 min');
    expect(untilText(45 * 60_000 + 59_000)).toBe('45 min');
    expect(untilText(59_000)).toBe('less than a minute');
  });

  it('warns in the last 10 minutes, and says ended at the end', () => {
    expect([11, 10, 1, 0, -1].map((m) => sessionNotice(m * 60_000))).toEqual([
      'none',
      'ending',
      'ending',
      'ended',
      'ended',
    ]);
  });
});
