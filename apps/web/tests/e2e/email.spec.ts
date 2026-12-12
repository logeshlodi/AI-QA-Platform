import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { requirement } from '@aiqa/shared';
import { KeycloakLoginPage, KeycloakUpdatePasswordPage } from './keycloak.page';
import { sendUpdatePasswordEmail } from './keycloak-admin';
import { expectMailpitRunning, linksIn, newestMailTo, readMail, type Mail } from './mailpit';
import { ISSUER, USERS } from './users';

/**
 * E-mail, end to end: Keycloak sends a real message over SMTP, Mailpit catches it, and the spec reads
 * it the way the user would, follows its link and finishes what it asks. Nothing leaves the machine.
 */
test.describe(
  'the password e-mail',
  { tag: ['@web', '@email', '@regression', '@team-platform'], annotation: requirement('WEB-5') },
  () => {
    // One mailbox and one password: the steps run in order, inside one test each, never in parallel.
    test('arrives, reads right, and its link sets a password that signs in', async ({
      page,
      browser,
      baseURL,
    }) => {
      await expectMailpitRunning();
      // A second of slack: Mailpit stamps the message with its own clock.
      const since = new Date(Date.now() - 1_000);
      await sendUpdatePasswordEmail(USERS.mail.username);

      let mail: Mail | undefined;
      await test.step('it arrives, addressed to the user, from the realm', async () => {
        await expect
          .poll(async () => (await newestMailTo(USERS.mail.email, since))?.ID, {
            message: `a mail to ${USERS.mail.email} in Mailpit`,
            timeout: 30_000,
          })
          .toBeTruthy();
        const summary = await newestMailTo(USERS.mail.email, since);
        mail = await readMail(summary!.ID);
        expect(mail.To.map((to) => to.Address)).toEqual([USERS.mail.email]);
        expect(mail.From.Address).toBe('no-reply@aiqa.test');
        expect(mail.From.Name).toBe('AI-QA Platform');
        expect(mail.Subject).toMatch(/update your account/i);
      });

      let link = '';
      await test.step('it says what to do, in both the text and the HTML part, with one link', async () => {
        expect(mail!.Text).toMatch(/update password/i);
        const links = linksIn(mail!.Text).filter((l) => l.startsWith(`${ISSUER}/login-actions/action-token`));
        expect(links).toHaveLength(1);
        link = links[0]!;
        // The HTML part carries the same link (with & written as &amp;).
        expect(mail!.HTML.replaceAll('&amp;', '&')).toContain(link);
      });

      const password = `dev-only-${randomUUID()}`;
      await test.step('its link lets the user choose a new password', async () => {
        await page.goto(link);
        await new KeycloakUpdatePasswordPage(page).choose(password);
      });

      await test.step('the new password signs in to the app, from a fresh browser', async () => {
        const context = await browser.newContext({ baseURL });
        try {
          const fresh = await context.newPage();
          await fresh.goto('/');
          await new KeycloakLoginPage(fresh).signIn({ username: USERS.mail.username, password });
          // The user has no dashboard role, so a working sign-in ends on the "no access" page.
          await expect(fresh).toHaveURL('/no-access');
        } finally {
          await context.close();
        }
      });
    });
  },
);
