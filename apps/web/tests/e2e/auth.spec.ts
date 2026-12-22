// End-to-end tests of signing in and out through Keycloak, including returning to the page asked
// for.
import { expect, test } from '@playwright/test';
import { KeycloakLoginPage } from './keycloak.page';
import { USERS } from './users';
import { requirement } from '@aiqa/shared';

test.describe(
  'signing in and out through Keycloak',
  { tag: ['@web', '@regression', '@team-platform'], annotation: requirement('WEB-1') },
  () => {
    test('a page asked for while signed out opens after signing in', async ({ page }) => {
      await page.goto('/flaky');
      await new KeycloakLoginPage(page).signIn(USERS.viewer);
      await expect(page).toHaveURL('/flaky');
      await expect(page.getByRole('heading', { name: 'Flaky tests' })).toBeVisible();
      await expect(page.getByRole('banner')).toContainText(`Signed in as ${USERS.viewer.name}`);
    });

    test('a wrong password stays on Keycloak and opens nothing', async ({ page }) => {
      await page.goto('/');
      const login = new KeycloakLoginPage(page);
      await login.signIn({ username: USERS.viewer.username, password: 'not-the-password' });
      await expect(page.getByText('Invalid username or password.')).toBeVisible();
      await login.expectShown();
    });

    test('signing out ends the Keycloak session too', async ({ page }) => {
      await page.goto('/');
      await new KeycloakLoginPage(page).signIn(USERS.viewer);
      await page.getByRole('link', { name: 'Sign out' }).click();
      await expect(page).toHaveURL('/signed-out');
      await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
      expect((await page.context().cookies()).map((c) => c.name)).not.toContain('aiqa_session');
      // Keycloak asks for the password again: its own session ended as well.
      await page.getByRole('link', { name: 'Sign in' }).click();
      await new KeycloakLoginPage(page).expectShown();
    });

    test('an account without the dashboard role sees "no access", not data', async ({ page }) => {
      await page.goto('/runs');
      await new KeycloakLoginPage(page).signIn(USERS.noAccess);
      await expect(page).toHaveURL('/no-access');
      await expect(page.getByRole('heading', { name: 'No access to the dashboard' })).toBeVisible();
      await expect(page.getByRole('main')).toContainText('dashboard-viewer');
      await page.goto('/runs/ui-08');
      await expect(page).toHaveURL('/no-access');
    });

    test('the return address after sign-in cannot point to another site', async ({ page }) => {
      await page.goto('/auth/login?returnTo=//evil.example/steal');
      await new KeycloakLoginPage(page).signIn(USERS.viewer);
      await expect(page).toHaveURL('/');
    });

    test('a changed session cookie counts as no session', async ({ page, context }) => {
      await page.goto('/');
      await new KeycloakLoginPage(page).signIn(USERS.viewer);
      const session = (await context.cookies()).find((c) => c.name === 'aiqa_session')!;
      expect(session.httpOnly).toBe(true);
      expect(session.sameSite).toBe('Lax');
      await context.addCookies([{ ...session, value: session.value.slice(0, -4) + 'AAAA' }]);
      await page.goto('/heals');
      // The app does not trust the cookie and sends the browser to Keycloak (already signed in there, so it comes straight back).
      await expect(page).toHaveURL('/heals');
      const renewed = (await context.cookies()).find((c) => c.name === 'aiqa_session')!;
      expect(renewed.value).not.toBe(session.value.slice(0, -4) + 'AAAA');
    });

    test('a sign-in started in another tab or long ago is refused', async ({ page }) => {
      await page.goto('/auth/callback?code=made-up&state=made-up');
      await expect(page).toHaveURL('/signed-out?error=sign-in-expired');
      // Scoped to main: Next.js keeps an empty role=alert route announcer on every page.
      await expect(page.getByRole('main').getByRole('alert')).toContainText('took too long');
    });

    test('another site cannot sign the person out by sending the browser to the sign-out address', async ({
      page,
      context,
      baseURL,
    }) => {
      await page.goto('/');
      await new KeycloakLoginPage(page).signIn(USERS.viewer);
      await expect(page).toHaveURL('/');
      // The attacker's page sends the browser to /auth/logout: a top-level navigation, which carries
      // the SameSite=Lax cookie, so only the cross-site check stands between it and a sign-out.
      await context.route('https://evil.example/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<script>location.href = ${JSON.stringify(`${baseURL}/auth/logout`)}</script>`,
        }),
      );
      await page.goto('https://evil.example/free-gift');
      await expect(page).toHaveURL('/');
      await expect(page.getByRole('banner')).toContainText(`Signed in as ${USERS.viewer.name}`);
      expect((await context.cookies()).map((c) => c.name)).toContain('aiqa_session');
    });

    test('the session cookie is HttpOnly, SameSite=Lax, for the whole app, for eight hours', async ({
      page,
      context,
    }) => {
      await page.goto('/');
      await new KeycloakLoginPage(page).signIn(USERS.viewer);
      await expect(page).toHaveURL('/');
      const session = (await context.cookies()).find((c) => c.name === 'aiqa_session')!;
      expect(session).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
      // Secure is set when the app is served over HTTPS (session.test.ts); this stack serves HTTP.
      const hoursLeft = (session.expires * 1000 - Date.now()) / 3_600_000;
      expect(hoursLeft).toBeGreaterThan(7.9);
      expect(hoursLeft).toBeLessThanOrEqual(8);
    });

    test('the JSON API refuses another origin, a body that is not JSON, and a caller with no session', async ({
      page,
      playwright,
      baseURL,
    }) => {
      await page.goto('/');
      await new KeycloakLoginPage(page).signIn(USERS.viewer);
      await expect(page).toHaveURL('/');
      const approve = (headers: Record<string, string>, data: string) =>
        page.request.post('/api/chat/approve', { headers, data });

      const foreign = await approve(
        { origin: 'https://evil.example', 'content-type': 'application/json' },
        '{}',
      );
      expect(foreign.status()).toBe(403);
      expect(await foreign.json()).toEqual({ error: 'cross-origin' });

      // A cross-site form can send text/plain without a preflight, so anything but JSON is refused.
      const plain = await approve({ origin: baseURL!, 'content-type': 'text/plain' }, '{}');
      expect(plain.status()).toBe(415);
      expect(await plain.json()).toEqual({ error: 'json only' });

      const anonymous = await playwright.request.newContext({ baseURL });
      const noSession = await anonymous.post('/api/chat/approve', {
        headers: { origin: baseURL!, 'content-type': 'application/json' },
        data: '{}',
      });
      expect(noSession.status()).toBe(401);
      expect(await noSession.json()).toEqual({ error: 'not signed in' });
      await anonymous.dispose();

      // Control: the same request from the app's own origin, signed in, gets past all three checks
      // and is refused only for its empty body.
      const genuine = await approve({ origin: baseURL!, 'content-type': 'application/json' }, '{}');
      expect(genuine.status()).toBe(400);
      expect(await genuine.json()).toEqual({ error: 'bad request' });
    });

    test('pages send the security headers', async ({ request }) => {
      const response = await request.get('/signed-out');
      expect(response.headers()['x-frame-options']).toBe('DENY');
      expect(response.headers()['x-content-type-options']).toBe('nosniff');
      expect(response.headers()['x-powered-by']).toBeUndefined();
    });
  },
);
