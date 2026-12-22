import type { Locator, Page } from '@playwright/test';

/**
 * The SauceDemo login page as a page object: its parts as locators, described by what a user sees,
 * and one action named for what the user means. The page-object, BDD, data-driven and
 * keyword-driven styles all use it, so a change to the page is made here once.
 */
export class LoginPage {
  /** SauceDemo's password for every demo user, printed on its login page. */
  static readonly PASSWORD = 'secret_sauce';

  readonly username: Locator;
  readonly password: Locator;
  readonly loginButton: Locator;
  readonly error: Locator;
  /** The heading of the page that opens after signing in. */
  readonly title: Locator;

  constructor(private readonly page: Page) {
    this.username = page.getByPlaceholder('Username').describe('Username field');
    this.password = page.getByPlaceholder('Password').describe('Password field');
    this.loginButton = page.getByRole('button', { name: 'Login' }).describe('Login button');
    this.error = page.getByTestId('error').describe('Login error banner');
    this.title = page.getByTestId('title').describe('Page title');
  }

  async open(): Promise<void> {
    await this.page.goto('https://www.saucedemo.com/');
  }

  async signInAs(username: string, password: string = LoginPage.PASSWORD): Promise<void> {
    await this.username.fill(username);
    await this.password.fill(password);
    await this.loginButton.click();
  }
}
