import { expect, type Page } from '@playwright/test';
import { ISSUER } from './users';

/** Keycloak's login page, as the `aiqa` realm serves it. */
export class KeycloakLoginPage {
  constructor(private readonly page: Page) {}

  readonly username = () => this.page.getByLabel('Username or email');
  readonly password = () => this.page.getByLabel('Password', { exact: true });
  readonly submit = () => this.page.getByRole('button', { name: 'Sign In' });

  async expectShown() {
    // The first form is served from .../protocol/openid-connect/auth (OpenID Connect) or
    // .../protocol/saml (a SAML request); after a failed attempt Keycloak serves it again from
    // .../login-actions/authenticate.
    const realm = ISSUER.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    await expect(this.page).toHaveURL(
      new RegExp(`^${realm}/(protocol/openid-connect/auth|protocol/saml|login-actions/)`),
    );
    await expect(this.username()).toBeVisible();
  }

  async signIn(user: { username: string; password: string }) {
    await this.expectShown();
    await this.username().fill(user.username);
    await this.password().fill(user.password);
    await this.submit().click();
  }
}

/** The pages behind the link in Keycloak's "update your account" e-mail. */
export class KeycloakUpdatePasswordPage {
  constructor(private readonly page: Page) {}

  // Keycloak may first list the actions asked for, with a link to go on.
  readonly proceed = () => this.page.getByRole('link', { name: /click here to proceed/i });
  // Matched from the start, past any spaces: Keycloak's template puts the label text on its own
  // indented line and may end it with a required asterisk, and a regular expression is tested against
  // that raw text, spaces included, not the tidied name a screen reader announces.
  readonly newPassword = () => this.page.getByLabel(/^\s*new password/i);
  readonly confirmPassword = () => this.page.getByLabel(/^\s*confirm password/i);
  readonly submit = () => this.page.getByRole('button', { name: /^submit$/i });
  readonly updated = () => this.page.getByText(/your account has been updated/i);

  async choose(password: string) {
    await expect(this.newPassword().or(this.proceed())).toBeVisible();
    if (await this.proceed().isVisible()) await this.proceed().click();
    // Say where Keycloak went instead, so a CI log alone shows why the form never came.
    await this.newPassword()
      .waitFor({ state: 'visible', timeout: 10_000 })
      .catch(async (error: unknown) => {
        const said = (await this.page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400);
        throw new Error(`No new-password field at ${this.page.url()}; the page said: ${said}`, {
          cause: error,
        });
      });
    await this.newPassword().fill(password);
    await this.confirmPassword().fill(password);
    await this.submit().click();
    await expect(this.updated()).toBeVisible();
  }
}
