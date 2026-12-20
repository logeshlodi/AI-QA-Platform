import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { compareLines } from '@aiqa/doc-compare';
import { emailSettings, notifyByEmail, notifyRunSchema } from '@aiqa/integrations';
import { expectMailpitRunning, newestMailTo, readMail, type Mail } from './mailpit';

/**
 * The run notification e-mail (`aiqa notify`), end to end: sent over SMTP to Mailpit, read back as a
 * person's mail client would, and held against reviewed baselines of its text and HTML parts, as the
 * PDF report and the exports are. A change to the message shows here as a line-by-line difference.
 * To accept one: write the new parts to tests/e2e/baselines/notify-email.{txt,html} and review them.
 */

const BASELINES = path.join(__dirname, 'baselines');

// A fixed run, so the message is the same on every machine and every day.
const RUN = notifyRunSchema.parse({
  suite: 'ui',
  pipeline: 'GitHub Actions',
  branch: 'main',
  sha: 'abc1234def5678',
  reportUrl: 'https://example.test/runs/42',
  startedAt: '2026-12-18T09:00:00.000Z',
  durationMs: 252_000,
  total: 120,
  passed: 112,
  failed: 7,
  flaky: 1,
  skipped: 0,
  failures: [
    {
      title: 'checkout › pays with a saved card [chromium]',
      file: 'checkout.spec.ts',
      error: 'expected 200, got 500',
      isNew: true,
    },
    {
      title: 'cart › shows the badge <b> & count [chromium]',
      file: 'cart.spec.ts',
      error: 'locator not found',
    },
    { title: 'login › locks after three tries [firefox]', file: 'login.spec.ts' },
    { title: 'inventory › sorts by price [chromium]', file: 'inventory.spec.ts' },
    { title: 'inventory › sorts by name [chromium]', file: 'inventory.spec.ts' },
    { title: 'menu › closes on Escape [webkit]', file: 'menu.spec.ts' },
    { title: 'footer › links to the privacy page [chromium]', file: 'footer.spec.ts' },
  ],
  changes: {
    newlyFailing: ['checkout › pays with a saved card [chromium]'],
    fixed: ['about › shows the version'],
  },
});

test.describe(
  'the run notification e-mail',
  { tag: ['@web', '@email', '@regression', '@team-platform'] },
  () => {
    test('arrives in Mailpit and matches its text and HTML baselines', async () => {
      await expectMailpitRunning();
      const to = `notify-${randomUUID()}@example.test`;
      const settings = emailSettings({
        NOTIFY_EMAIL_TO: to,
        SMTP_URL: process.env.SMTP_URL ?? 'smtp://localhost:1025',
        MAIL_FROM: 'AI-QA Platform <no-reply@aiqa.test>',
      })!;
      // A second of slack: Mailpit stamps the message with its own clock.
      const since = new Date(Date.now() - 1_000);
      const outcome = await notifyByEmail(settings, RUN, { send: true });
      expect(outcome.sent).toBe(true);

      let mail: Mail | undefined;
      await test.step('it arrives, from the platform, to the one address', async () => {
        await expect
          .poll(async () => (await newestMailTo(to, since))?.ID, {
            message: `a mail to ${to} in Mailpit`,
            timeout: 30_000,
          })
          .toBeTruthy();
        mail = await readMail((await newestMailTo(to, since))!.ID);
        expect(mail.To.map((t) => t.Address)).toEqual([to]);
        expect(mail.From).toEqual({ Name: 'AI-QA Platform', Address: 'no-reply@aiqa.test' });
        expect(mail.Subject).toBe('[aiqa] ui failed on main: 7 of 120 tests failed');
      });

      await test.step('its text part matches the baseline, line by line', async () => {
        const expected = fs.readFileSync(path.join(BASELINES, 'notify-email.txt'), 'utf8');
        expect(compareLines(expected, mail!.Text)).toEqual([]);
      });

      await test.step('its HTML part matches the baseline, line by line', async () => {
        const expected = fs.readFileSync(path.join(BASELINES, 'notify-email.html'), 'utf8');
        expect(compareLines(expected, mail!.HTML)).toEqual([]);
      });
    });
  },
);
