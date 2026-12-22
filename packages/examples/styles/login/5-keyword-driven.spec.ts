import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { KEYWORDS, parseKeywordFile } from './keywords/keywords';

// Style 5, keyword-driven: the tests are written in keywords/login.keywords.tsv, not here. This file
// only reads them and runs each keyword as a named step, so the report reads like the keyword file.

const tests = parseKeywordFile(
  fs.readFileSync(path.join(__dirname, 'keywords', 'login.keywords.tsv'), 'utf8'),
);

test.describe('Login, keyword-driven', { tag: ['@lab', '@team-storefront'] }, () => {
  for (const { name, steps } of tests) {
    test(name, async ({ page }) => {
      for (const { keyword, argument } of steps) {
        await test.step(`${keyword} ${argument}`.trim(), () => KEYWORDS[keyword]!(page, argument));
      }
    });
  }
});
