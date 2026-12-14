/**
 * When the next nightly CI run starts, and how to say it to a viewer in their own time zone. Pure
 * functions, so the unit tests and the browser (NextNightly.tsx, under Playwright's clock) agree.
 */

export interface DailySchedule {
  /** The start, in UTC, as cron writes it. */
  utcHour: number;
  utcMinute: number;
}

/** The nightly CI run: `30 1 * * *` in .github/workflows/ci.yml (a unit test keeps the two equal). */
export const NIGHTLY_CI: DailySchedule = { utcHour: 1, utcMinute: 30 };

/** The next start strictly after `now`: today's if it is still to come, else tomorrow's. */
export function nextRunAt(now: Date, schedule: DailySchedule): Date {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    schedule.utcHour,
    schedule.utcMinute,
  );
  // Day arithmetic in UTC: a UTC day always has 24 hours, so a daylight saving change cannot
  // shift the run. Only the local time it is shown in moves.
  return new Date(today > now.getTime() ? today : today + 24 * 60 * 60_000);
}

/** "13 h 30 min", "45 min", "less than a minute". */
export function untilText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'less than a minute';
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/**
 * The time in the viewer's zone, with the zone's short name, as British English writes it:
 * "Sun 28 Mar, 02:30 BST". `timeZone` is for tests; the browser uses its own.
 */
export function localTimeText(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
    ...(timeZone ? { timeZone } : {}),
  })
    .format(date)
    .replace(/ at /, ', ');
}

/** What the session banner says with `ms` left: nothing yet, a warning, or that it has ended. */
export function sessionNotice(ms: number, warnBeforeMs = 10 * 60_000): 'none' | 'ending' | 'ended' {
  if (ms <= 0) return 'ended';
  return ms <= warnBeforeMs ? 'ending' : 'none';
}
