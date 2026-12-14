import { expect, test } from '@playwright/test';

// Time in the browser, under Playwright's clock (page.clock): the browser's Date and timers run on a
// clock the test sets and moves, so hours pass in milliseconds and a daylight saving change can be
// visited any day of the year. The server keeps real time; what is tested here is what the page does
// with the browser's time: the session-expiry warning and the next nightly run in the viewer's zone.
// Signed in as the viewer (project "dashboard"); the session is 8 hours long (src/lib/session.ts).

test.describe('Session expiry, on the browser clock', () => {
  test('nothing is shown for most of the session; a warning in the last 10 minutes; then "ended"', async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto('/runs');
    const notice = page.getByText(/Your session (ends|has ended)/);
    await expect(page.getByRole('table', { name: 'All runs' })).toBeVisible();
    await expect(notice).toHaveCount(0);

    // The viewer's session started when the suite signed in, some minutes ago (up to 30 in a long
    // run). From 7 h 30 min on, a minute at a time, the warning must show before the session ends:
    // a one-minute step cannot jump over a ten-minute window.
    await page.clock.fastForward('07:30:00');
    const warning = page.getByRole('status').filter({ hasText: 'Your session ends in' });
    await expect
      .poll(
        async () => {
          await page.clock.fastForward('00:01:00');
          return warning.count();
        },
        { message: 'the warning shows in the last 10 minutes', intervals: [50], timeout: 30_000 },
      )
      .toBe(1);
    await expect(warning).toHaveText(
      /^Your session ends in (\d+ min|less than a minute)\. Sign in again to keep working\.$/,
    );
    await expect(warning.getByRole('link', { name: 'Sign in again' })).toHaveAttribute(
      'href',
      '/auth/login?returnTo=%2Fruns',
    );

    await page.clock.fastForward('00:11:00');
    // Filtered by its words: Next.js has its own role="alert" element, the route announcer.
    await expect(page.getByRole('alert').filter({ hasText: 'Your session has ended' })).toHaveText(
      'Your session has ended. Sign in again to keep working.',
    );
  });
});

test.describe("The next nightly run, in the viewer's own time zone", () => {
  const nightly = (page: import('@playwright/test').Page) => page.getByTestId('next-nightly');

  test.describe('in Kolkata (no daylight saving)', () => {
    test.use({ timezoneId: 'Asia/Kolkata' });

    test('shows 07:00 local time, counts down, and moves to the next day once the run has started', async ({
      page,
    }) => {
      await page.clock.install({ time: new Date('2026-12-14T00:00:00Z') });
      await page.goto('/kpis');
      await expect(nightly(page)).toHaveText(/^Next nightly CI run: Mon 14 Dec, 07:00 .+, in 1 h 30 min$/);
      // The machine-readable time beside the words: the run's start in UTC.
      await expect(nightly(page).getByText('Mon 14 Dec, 07:00')).toHaveAttribute(
        'datetime',
        '2026-12-14T01:30:00.000Z',
      );

      // An hour on: the countdown follows (the component looks again every 30 s).
      await page.clock.fastForward('01:00:00');
      await expect(nightly(page)).toHaveText(/, in 30 min$/);

      // Past 01:30 UTC: today's run has started, so tomorrow's is the next one.
      await page.clock.fastForward('00:31:00');
      await expect(nightly(page)).toHaveText(/^Next nightly CI run: Tue 15 Dec, 07:00 .+, in 23 h 59 min$/);
    });
  });

  test.describe('in London, across the change to summer time', () => {
    test.use({ timezoneId: 'Europe/London' });

    test('the same 01:30 UTC run shows at 01:30 GMT before the change and 02:30 BST after it', async ({
      page,
    }) => {
      // Summer time starts at 01:00 UTC on Sunday 28 March 2027.
      await page.clock.install({ time: new Date('2027-03-26T12:00:00Z') });
      await page.goto('/kpis');
      // The zone's short name comes from the browser's time-zone data: Chromium writes "GMT+0" where
      // Node writes "GMT" (and may write "GMT+1" for "BST"); the hour and the offset are what matter.
      await expect(nightly(page)).toHaveText(
        /^Next nightly CI run: Sat 27 Mar, 01:30 GMT(\+0)?, in 13 h 30 min$/,
      );

      await page.clock.fastForward('24:00:00');
      await expect(nightly(page)).toHaveText(
        /^Next nightly CI run: Sun 28 Mar, 02:30 (BST|GMT\+1), in 13 h 30 min$/,
      );
    });
  });
});
