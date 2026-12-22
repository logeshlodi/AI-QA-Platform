import { expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { LoginPage } from '../login.page';

// The steps behind login.feature. Each Gherkin line matches one step here; the {string} in a step's
// text is the quoted value in the scenario. The steps call the same page object as style 2.

const { Given, When, Then } = createBdd();

Given('I am on the login page', async ({ page }) => {
  await new LoginPage(page).open();
});

When('I sign in as {string}', async ({ page }, username: string) => {
  await new LoginPage(page).signInAs(username);
});

Then('I see the page {string}', async ({ page }, title: string) => {
  await expect(new LoginPage(page).title).toHaveText(title);
});

Then('I am told {string}', async ({ page }, message: string) => {
  await expect(new LoginPage(page).error).toContainText(message);
});
