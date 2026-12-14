/**
 * Playwright's expect with the document matchers added. A package's fixtures re-export it, or a spec
 * extends its own expect with `docMatchers`:
 *
 *   import { expect as docExpect } from '@aiqa/doc-compare/playwright';
 *   const download = await page.waitForEvent('download');
 *   await docExpect(download).toMatchCsv('tests/baselines/runs.csv', { ignore: ['Started'] });
 */
import { expect as base } from '@playwright/test';
import { docMatchers } from './matchers';

export const expect = base.extend(docMatchers);
export { docMatchers };
