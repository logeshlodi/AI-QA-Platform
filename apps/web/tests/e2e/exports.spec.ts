// End-to-end tests of the runs exports (CSV, Excel and e-mail), each file compared cell by cell
// with a baseline.
import path from 'node:path';
import { expect as docExpect } from '@aiqa/doc-compare/playwright';
import { expect, test } from '@playwright/test';
import {
  expectMailpitRunning,
  htmlLinks,
  newestMailTo,
  readAttachment,
  readMail,
  type Mail,
} from './mailpit';

/**
 * The runs list leaves the app three ways: as a CSV download, as an Excel download, and e-mailed to
 * the person with both files attached. Each file is held against a reviewed baseline, cell by cell,
 * so a changed column, a lost row or a wrong number fails with the cell that differs. The data is the
 * fixture set (tests/fixtures/seed.ts), the same on every run.
 */
const BASELINES = path.join(__dirname, 'baselines');
const csvBaseline = path.join(BASELINES, 'runs-ui.csv');
const xlsxBaseline = path.join(BASELINES, 'runs-ui.xlsx');
// The About sheet says when the file was exported: compared by field, the time itself left out.
const workbookOptions = { key: 'Run', perSheet: { About: { key: 'Field', ignore: ['Value'] } } };
const VIEWER_EMAIL = 'qa-viewer@aiqa.test';

test.describe('runs export', { tag: ['@web', '@regression', '@team-platform'] }, () => {
  test('the ui suite downloads as CSV and as Excel, each matching its baseline', async ({ page }) => {
    await page.goto('/runs?suite=ui');
    const exportForm = page.getByRole('form', { name: 'Export these runs' });

    const [csv] = await Promise.all([
      page.waitForEvent('download'),
      exportForm.getByRole('link', { name: 'Download CSV' }).click(),
    ]);
    expect(csv.suggestedFilename()).toBe('runs-ui.csv');
    await docExpect(csv).toMatchCsv(csvBaseline, { key: 'Run' });

    const [xlsx] = await Promise.all([
      page.waitForEvent('download'),
      exportForm.getByRole('link', { name: 'Download Excel' }).click(),
    ]);
    expect(xlsx.suggestedFilename()).toBe('runs-ui.xlsx');
    await docExpect(xlsx).toMatchExcel(xlsxBaseline, workbookOptions);
  });

  test(
    'e-mailed, it arrives with both files, says what it carries, and links back to the list',
    { tag: '@email' },
    async ({ page }) => {
      await expectMailpitRunning();
      // A second of slack: Mailpit stamps the message with its own clock.
      const since = new Date(Date.now() - 1_000);
      await page.goto('/runs?suite=ui');
      await page.getByRole('button', { name: 'E-mail me this export' }).click();
      await expect(page.getByRole('status')).toHaveText(/^Sent\./);

      let mail: Mail | undefined;
      await test.step('it arrives, to the person signed in, from the app', async () => {
        await expect
          .poll(async () => (await newestMailTo(VIEWER_EMAIL, since))?.ID, {
            message: `a mail to ${VIEWER_EMAIL} in Mailpit`,
            timeout: 30_000,
          })
          .toBeTruthy();
        mail = await readMail((await newestMailTo(VIEWER_EMAIL, since))!.ID);
        expect(mail.To.map((to) => to.Address)).toEqual([VIEWER_EMAIL]);
        expect(mail.From).toEqual({ Name: 'AI-QA Platform', Address: 'no-reply@aiqa.test' });
        expect(mail.Subject).toBe('Your runs export: the ui suite, 8 runs');
      });

      await test.step('its HTML part has one link, and it opens the same list', async () => {
        const links = htmlLinks(mail!.HTML);
        expect(links).toHaveLength(1);
        expect(links[0]!.text).toBe('See them in the dashboard');
        expect(mail!.Text).toContain(links[0]!.href);
        await page.goto(links[0]!.href);
        await expect(page.getByRole('table', { name: 'Runs of the ui suite' })).toBeVisible();
      });

      await test.step('it carries the CSV and the workbook, each matching its baseline', async () => {
        expect(mail!.Attachments.map((a) => [a.FileName, a.ContentType.split(';')[0]])).toEqual([
          ['runs-ui.csv', 'text/csv'],
          ['runs-ui.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
        ]);
        const [csv, xlsx] = mail!.Attachments;
        await docExpect(await readAttachment(mail!.ID, csv!)).toMatchCsv(csvBaseline, { key: 'Run' });
        await docExpect(await readAttachment(mail!.ID, xlsx!)).toMatchExcel(xlsxBaseline, workbookOptions);
      });
    },
  );
});
