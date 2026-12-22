import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { LoginPage } from './login.page';

// Style 4, data-driven: one test body, run once per row of data/logins.json. A new case is a new
// row, not new code. The file is checked with zod first, so a typo in it fails with the row and the
// field, before any browser opens.

const Row = z.object({
  case: z.string().min(1),
  username: z.string().min(1),
  password: z.string().min(1).optional(),
  /** Which part of the page the user should see: the next page's title, or the error banner. */
  sees: z.enum(['title', 'error']),
  text: z.string().min(1),
});
const rows = z
  .array(Row)
  .min(1)
  .parse(JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'logins.json'), 'utf8')));

test.describe('Login, data-driven', { tag: ['@lab', '@team-storefront'] }, () => {
  for (const row of rows) {
    test(row.case, async ({ page }) => {
      const login = new LoginPage(page);
      await login.open();
      await login.signInAs(row.username, row.password);
      await expect(login[row.sees]).toContainText(row.text);
    });
  }
});
