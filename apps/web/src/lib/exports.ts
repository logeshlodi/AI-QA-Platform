/**
 * The runs list as files a person takes away: CSV for any tool, an Excel workbook for people who live
 * in Excel. Both carry the same columns in the same order, so a download test can hold each against
 * its baseline. The CSV has no export time in it (the same data gives the same file); the workbook
 * says when it was exported on a sheet of its own, which comparisons leave out.
 */
import ExcelJS from 'exceljs';
import type { RunRow } from '@aiqa/dashboard';

export const EXPORT_COLUMNS = [
  'Run',
  'Suite',
  'Started (UTC)',
  'Environment',
  'Passed',
  'Failed',
  'Flaky',
  'Skipped',
  'Duration (s)',
] as const;

export type ExportFormat = 'csv' | 'xlsx';

/** One run as the export's cells, in EXPORT_COLUMNS order. */
function cells(row: RunRow): (string | number)[] {
  return [
    row.id,
    row.suite,
    // To the minute, as the pages show it: "2026-11-20 09:00".
    row.startedAt.slice(0, 16).replace('T', ' '),
    row.environment,
    row.passed,
    row.failed,
    row.flaky,
    row.skipped,
    Math.round(row.durationMs / 100) / 10,
  ];
}

/** A field quoted when it holds a comma, a quote or a line break (RFC 4180). */
const field = (value: string | number) => {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** The runs as CSV: a header line, then one line a run, CRLF line ends as RFC 4180 asks. */
export function runsCsv(rows: RunRow[]): string {
  return [EXPORT_COLUMNS, ...rows.map(cells)].map((line) => line.map(field).join(',')).join('\r\n') + '\r\n';
}

/** The runs as a workbook: sheet "Runs" (header, frozen, then one row a run) and sheet "About". */
export async function runsWorkbook(
  rows: RunRow[],
  about: { suite?: string; exportedAt: Date },
): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = 'AI-QA-Platform';
  const runs = book.addWorksheet('Runs', { views: [{ state: 'frozen', ySplit: 1 }] });
  runs.addRow([...EXPORT_COLUMNS]).font = { bold: true };
  for (const row of rows) runs.addRow(cells(row));
  runs.columns.forEach((column, i) => {
    column.width = i === 0 ? 14 : i === 2 ? 18 : 12;
  });
  const info = book.addWorksheet('About');
  info.addRow(['Field', 'Value']).font = { bold: true };
  info.addRow(['Runs', rows.length]);
  info.addRow(['Suite', about.suite ?? 'all']);
  info.addRow(['Exported (UTC)', about.exportedAt.toISOString().slice(0, 16).replace('T', ' ')]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** The file name a download is saved as: runs-ui.csv, runs-all.xlsx. */
export const exportFileName = (format: ExportFormat, suite?: string) =>
  `runs-${(suite ?? 'all').replace(/[^a-z0-9-]/gi, '')}.${format}`;

export const CONTENT_TYPES: Record<ExportFormat, string> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
