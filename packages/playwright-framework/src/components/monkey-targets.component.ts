import type { Locator, Page } from '@playwright/test';

/**
 * What a random "monkey" may press on a SauceDemo page. Links that leave the site and the logout link
 * are left out: the first would test someone else's site, and the second would end the walk early.
 */
export class MonkeyTargets {
  readonly clickables: Locator;
  readonly textFields: Locator;
  readonly landmark: Locator;

  constructor(page: Page) {
    this.clickables = page
      .locator('button, a[href]:not([href^="http"]):not([data-test="logout-sidebar-link"])')
      .filter({ visible: true })
      .describe('Visible buttons and on-site links');
    this.textFields = page.getByRole('textbox').filter({ visible: true }).describe('Visible text fields');
    // Both the shop pages and the login page show the Swag Labs logo; a page without it is broken.
    this.landmark = page.locator('.app_logo, .login_logo').describe('Swag Labs logo');
  }
}
