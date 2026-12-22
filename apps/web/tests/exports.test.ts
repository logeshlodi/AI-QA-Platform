// Unit tests for the runs export files and the export e-mail.
import { describe, expect, it } from 'vitest';
import { compareExcel, readWorkbook } from '@aiqa/doc-compare';
import type { RunRow } from '@aiqa/dashboard';
import { exportFileName, runsCsv, runsWorkbook } from '../src/lib/exports';
import { exportMail } from '../src/lib/mail';

const rows: RunRow[] = [
  {
    id: 'ui-08',
    suite: 'ui',
    startedAt: '2026-11-20T09:00:00.000Z',
    environment: 'local, "laptop"',
    passed: 4,
    failed: 1,
    flaky: 1,
    skipped: 0,
    durationMs: 61_240,
  },
];

describe('runs export', () => {
  it('writes RFC 4180 CSV: a header, quoted fields where needed, CRLF line ends', () => {
    expect(runsCsv(rows)).toBe(
      'Run,Suite,Started (UTC),Environment,Passed,Failed,Flaky,Skipped,Duration (s)\r\n' +
        'ui-08,ui,2026-11-20 09:00,"local, ""laptop""",4,1,1,0,61.2\r\n',
    );
  });

  it('writes the same cells to the workbook, and when it was exported on a sheet of its own', async () => {
    const book = await runsWorkbook(rows, { suite: 'ui', exportedAt: new Date('2026-12-14T10:05:00Z') });
    const [runs, about] = await readWorkbook(book);
    expect(runs!.rows[0]).toMatchObject({
      Run: 'ui-08',
      Environment: 'local, "laptop"',
      'Duration (s)': 61.2,
    });
    expect(about!.rows).toContainEqual({ Field: 'Exported (UTC)', Value: '2026-12-14 10:05' });
    // Exported at another time, the workbook still matches once the About sheet's time is left out.
    const later = await runsWorkbook(rows, { suite: 'ui', exportedAt: new Date('2027-01-01T00:00:00Z') });
    expect(
      await compareExcel(book, later, { perSheet: { About: { key: 'Field', ignore: ['Value'] } } }),
    ).toEqual([]);
  });

  it('names the file by suite, keeping only safe characters', () => {
    expect(exportFileName('csv', 'ui')).toBe('runs-ui.csv');
    expect(exportFileName('xlsx')).toBe('runs-all.xlsx');
    expect(exportFileName('csv', '../x')).toBe('runs-x.csv');
  });
});

describe('export e-mail', () => {
  const mail = exportMail({
    to: 'qa-viewer@aiqa.test',
    name: 'Dana <QA>',
    suite: 'ui',
    runs: 8,
    attachments: [{ filename: 'runs-ui.csv', contentType: 'text/csv', content: 'x' }],
  });

  it('says what it carries and links back to the same list, in text and HTML', () => {
    expect(mail.subject).toBe('Your runs export: the ui suite, 8 runs');
    expect(mail.text).toContain('See them in the dashboard: http://localhost:3200/runs?suite=ui');
    expect(mail.html).toContain(
      '<a href="http://localhost:3200/runs?suite=ui">See them in the dashboard</a>',
    );
  });

  it('escapes the person’s name in the HTML', () => {
    expect(mail.html).toContain('Hello Dana &lt;QA&gt;,');
    expect(mail.text).toContain('Hello Dana <QA>,');
  });
});
