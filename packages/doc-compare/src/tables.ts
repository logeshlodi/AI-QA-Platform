/**
 * Tables, compared cell by cell: the core that CSV and Excel comparisons share. Rows are matched by a
 * key column when there is one (so a reordered export still matches), columns by name (so a moved
 * column still matches), numbers within a tolerance, and columns meant to change are left out.
 * Every difference is a sentence a reviewer can act on: "row SKU-2, column price: expected 19.99, got 19.98".
 */
import { parseCsv } from '@aiqa/test-data-engine';

export type Cell = string | number | boolean | Date | null;
export type Row = Record<string, Cell>;

export interface TableOptions {
  /** The column that identifies a row. Without it, rows are compared by position. */
  key?: string;
  /** Columns left out of the comparison (an export time, a generated id). */
  ignore?: string[];
  /** Largest difference between two numbers that still counts as equal (default 0). */
  tolerance?: number;
  /** Per column tolerances, which win over `tolerance` for their column. */
  tolerances?: Record<string, number>;
}

const NUMBER = /^-?\d+(\.\d+)?$/;

/** A cell as a number when it is one ("19.99" and 19.99 alike), otherwise undefined. */
function asNumber(cell: Cell): number | undefined {
  if (typeof cell === 'number') return cell;
  if (typeof cell === 'string' && NUMBER.test(cell.trim())) return Number(cell);
  return undefined;
}

/** A cell as text a person reads: dates as ISO days or instants, nothing as an empty string. */
export function cellText(cell: Cell): string {
  if (cell === null) return '';
  if (cell instanceof Date) {
    const iso = cell.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  return String(cell).trim();
}

function cellsDiffer(expected: Cell, actual: Cell, tolerance: number): boolean {
  const e = asNumber(expected);
  const a = asNumber(actual);
  // A tiny epsilon so that 0.1 + 0.2 against 0.3 is not a difference at tolerance 0.
  if (e !== undefined && a !== undefined) return Math.abs(e - a) > tolerance + 1e-9;
  return cellText(expected) !== cellText(actual);
}

/** Columns missing on either side, as sentences, and the columns both sides have. */
function compareColumns(expected: string[], actual: string[]): { differences: string[]; shared: string[] } {
  const have = new Set(actual);
  return {
    differences: [
      ...expected.filter((c) => !have.has(c)).map((c) => `column ${c} is missing`),
      ...actual.filter((c) => !expected.includes(c)).map((c) => `column ${c} is not expected`),
    ],
    shared: expected.filter((c) => have.has(c)),
  };
}

/**
 * Differences between two tables given as rows, as sentences; an empty list means they match.
 * `columns` gives each side's header when it has no rows (an export with a header and nothing else).
 */
export function compareRows(
  expected: Row[],
  actual: Row[],
  options: TableOptions = {},
  columns: { expected?: string[]; actual?: string[] } = {},
): string[] {
  const ignore = new Set(options.ignore ?? []);
  const kept = (rows: Row[], header: string[] | undefined) =>
    (rows[0] ? Object.keys(rows[0]) : (header ?? [])).filter((c) => !ignore.has(c));
  const { differences, shared } = compareColumns(
    kept(expected, columns.expected),
    kept(actual, columns.actual),
  );
  const toleranceOf = (column: string) => options.tolerances?.[column] ?? options.tolerance ?? 0;

  const label = (row: Row, index: number) =>
    options.key ? `row ${cellText(row[options.key] ?? null)}` : `row ${index + 1}`;
  const compareRow = (name: string, e: Row, a: Row) => {
    for (const column of shared) {
      const want = e[column] ?? null;
      const got = a[column] ?? null;
      if (cellsDiffer(want, got, toleranceOf(column)))
        differences.push(`${name}, column ${column}: expected ${cellText(want)}, got ${cellText(got)}`);
    }
  };

  if (options.key) {
    const key = options.key;
    const byKey = (rows: Row[]) => new Map(rows.map((r) => [cellText(r[key] ?? null), r]));
    const want = byKey(expected);
    const got = byKey(actual);
    for (const [id, row] of want) {
      const other = got.get(id);
      if (other) compareRow(`row ${id}`, row, other);
      else differences.push(`row ${id} is missing`);
    }
    for (const id of got.keys()) if (!want.has(id)) differences.push(`row ${id} is not expected`);
  } else {
    expected.forEach((row, i) => {
      const other = actual[i];
      if (other) compareRow(label(row, i), row, other);
      else differences.push(`${label(row, i)} is missing`);
    });
    for (let i = expected.length; i < actual.length; i++)
      differences.push(`${label(actual[i]!, i)} is not expected`);
  }
  return differences;
}

/** The header line of a CSV text, for a file with no rows. */
const csvHeader = (text: string) =>
  (text.replace(/^﻿/, '').split(/\r?\n/)[0] ?? '')
    .split(',')
    .map((c) => c.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);

/** Differences between two CSV documents, as sentences. Rows are numbered from 1, after the header. */
export function compareCsv(expectedText: string, actualText: string, options: TableOptions = {}): string[] {
  return compareRows(parseCsv(expectedText), parseCsv(actualText), options, {
    expected: csvHeader(expectedText),
    actual: csvHeader(actualText),
  });
}
