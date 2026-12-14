/**
 * Excel workbooks (.xlsx), compared sheet by sheet and cell by cell with the table rules in tables.ts.
 * The first row of each sheet is its header. A formula is compared by the value it last calculated,
 * which is what the reader of the file sees, and a cell's number format is not compared.
 */
import ExcelJS from 'exceljs';
import { cellText, compareRows, type Cell, type Row, type TableOptions } from './tables';

export interface Sheet {
  name: string;
  header: string[];
  rows: Row[];
}

export interface ExcelOptions extends TableOptions {
  /** Only these sheets (by name); default every sheet of the expected workbook. */
  sheets?: string[];
  /** Per sheet options, which win over the ones above for that sheet. */
  perSheet?: Record<string, TableOptions>;
}

/** A cell's value as the reader sees it: rich text as its text, a formula as its result, a link as its text. */
function valueOf(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value;
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('formula' in value || 'sharedFormula' in value)
      return valueOf((value as { result?: ExcelJS.CellValue }).result ?? null);
    if ('text' in value && 'hyperlink' in value) return String(value.text);
    if ('error' in value) return String(value.error);
  }
  return String(value);
}

/** Every sheet of a workbook as a header and rows keyed by it. */
export async function readWorkbook(file: Buffer | Uint8Array): Promise<Sheet[]> {
  const workbook = new ExcelJS.Workbook();
  // exceljs types its argument as its own Buffer; a Uint8Array view of the same bytes reads the same.
  await workbook.xlsx.load(Buffer.from(file) as unknown as ExcelJS.Buffer);
  return workbook.worksheets.map((sheet) => {
    const header: string[] = [];
    sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, column) => {
      header[column - 1] = cellText(valueOf(cell.value));
    });
    const rows: Row[] = [];
    for (let r = 2; r <= sheet.rowCount; r++) {
      const line = sheet.getRow(r);
      if (!line.hasValues) continue;
      const row: Row = {};
      header.forEach((name, i) => {
        if (name) row[name] = valueOf(line.getCell(i + 1).value);
      });
      rows.push(row);
    }
    return { name: sheet.name, header: header.filter(Boolean), rows };
  });
}

/** Differences between two workbooks, as sentences, each starting with its sheet's name. */
export async function compareExcel(
  expected: Buffer | Uint8Array,
  actual: Buffer | Uint8Array,
  options: ExcelOptions = {},
): Promise<string[]> {
  const want = await readWorkbook(expected);
  const got = new Map((await readWorkbook(actual)).map((s) => [s.name, s]));
  const names = options.sheets ?? want.map((s) => s.name);
  const differences: string[] = [];
  for (const name of names) {
    const e = want.find((s) => s.name === name);
    const a = got.get(name);
    if (!e) {
      differences.push(`sheet ${name} is not in the expected workbook`);
      continue;
    }
    if (!a) {
      differences.push(`sheet ${name} is missing`);
      continue;
    }
    const sheetOptions = { ...options, ...options.perSheet?.[name] };
    for (const d of compareRows(e.rows, a.rows, sheetOptions, { expected: e.header, actual: a.header }))
      differences.push(`sheet ${name}: ${d}`);
  }
  if (!options.sheets)
    for (const name of got.keys())
      if (!want.some((s) => s.name === name)) differences.push(`sheet ${name} is not expected`);
  return differences;
}
