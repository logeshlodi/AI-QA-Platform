import { expect, test, type Page } from '@playwright/test';
import { requirement } from '@aiqa/shared';
import { KeycloakLoginPage } from './keycloak.page';
import { USERS } from './users';

// The token matrix's SAML row: signing in to the web app with SAML 2.0, Keycloak as the identity
// provider (src/lib/saml.ts). The browser goes to /auth/saml/login, signs in on Keycloak's form, and
// Keycloak posts a signed response back to /auth/saml/acs. A response that was changed, that answers
// another sign-in, or that nobody in this browser asked for, signs nobody in.

const ACS = '**/auth/saml/acs';

/** Starts a SAML sign-in and fills Keycloak's form, without waiting for the way back. */
async function startSamlSignIn(page: Page, user: { username: string; password: string }, returnTo = '/') {
  await page.goto(`/auth/saml/login?returnTo=${encodeURIComponent(returnTo)}`);
  await new KeycloakLoginPage(page).signIn(user);
}

/** The SAMLResponse Keycloak posts to the app, read from the browser's own request. */
async function capturedResponse(page: Page): Promise<string> {
  const request = await page.waitForRequest(
    (r) => r.url().endsWith('/auth/saml/acs') && r.method() === 'POST',
  );
  return new URLSearchParams(request.postData() ?? '').get('SAMLResponse') ?? '';
}

test.describe(
  'signing in with SAML through Keycloak',
  { tag: ['@web', '@security', '@regression', '@team-platform'], annotation: requirement('WEB-1') },
  () => {
    test('a SAML sign-in opens the page asked for, as the same person with the same roles', async ({
      page,
    }) => {
      await startSamlSignIn(page, USERS.viewer, '/flaky');
      await expect(page).toHaveURL('/flaky');
      await expect(page.getByRole('heading', { name: 'Flaky tests' })).toBeVisible();
      await expect(page.getByRole('banner')).toContainText(`Signed in as ${USERS.viewer.name}`);
    });

    test('the roles come from the SAML assertion: an account without the dashboard role sees "no access"', async ({
      page,
    }) => {
      await startSamlSignIn(page, USERS.noAccess, '/runs');
      await expect(page).toHaveURL('/no-access');
      await expect(page.getByRole('heading', { name: 'No access to the dashboard' })).toBeVisible();
    });

    test('a response changed on its way back is refused: its signature no longer matches', async ({
      page,
    }) => {
      // The person's name in the signed assertion is swapped for an administrator's before the app sees it.
      await page.route(ACS, async (route) => {
        const form = new URLSearchParams(route.request().postData() ?? '');
        const xml = Buffer.from(form.get('SAMLResponse') ?? '', 'base64').toString('utf8');
        expect(xml).toContain('>qa-viewer<');
        form.set('SAMLResponse', Buffer.from(xml.replaceAll('>qa-viewer<', '>qa-admin<')).toString('base64'));
        await route.continue({ postData: form.toString() });
      });
      await startSamlSignIn(page, USERS.viewer);
      await expect(page).toHaveURL('/signed-out?error=sign-in-failed');
      expect((await page.context().cookies()).map((c) => c.name)).not.toContain('aiqa_session');
    });

    test('a response nobody in this browser asked for is refused', async ({ page, playwright, baseURL }) => {
      const posted = capturedResponse(page);
      await startSamlSignIn(page, USERS.viewer);
      const samlResponse = await posted;
      await expect(page).toHaveURL('/');

      // Another browser, with no sign-in of its own under way, is handed the same response.
      const elsewhere = await playwright.request.newContext({ baseURL });
      const replayed = await elsewhere.post('/auth/saml/acs', {
        form: { SAMLResponse: samlResponse },
        maxRedirects: 0,
      });
      expect(replayed.status()).toBe(303);
      expect(replayed.headers().location).toContain('/signed-out?error=sign-in-expired');
      expect(replayed.headers()['set-cookie'] ?? '').not.toContain('aiqa_session=');
      await elsewhere.dispose();
    });

    test('an old response cannot finish a newer sign-in: it answers another request', async ({ page }) => {
      const posted = capturedResponse(page);
      await startSamlSignIn(page, USERS.viewer);
      const oldResponse = await posted;
      await expect(page).toHaveURL('/');

      // A second sign-in starts (a new request id in the browser's cookie), and the old response is
      // sent in its place.
      await page.route(ACS, async (route) => {
        const form = new URLSearchParams(route.request().postData() ?? '');
        form.set('SAMLResponse', oldResponse);
        await route.continue({ postData: form.toString() });
      });
      await page.goto('/auth/saml/login?returnTo=/heals');
      await expect(page).toHaveURL('/signed-out?error=sign-in-failed');
    });
  },
);
