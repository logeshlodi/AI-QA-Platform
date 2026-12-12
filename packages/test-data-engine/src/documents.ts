import { parseCsv } from './files';

/**
 * Document and file comparison: an exported file against the one it should equal, reporting each
 * difference in words a reviewer can act on ("row SKU-2, column price: expected 19.99, got 19.98")
 * rather than "files differ". Two kinds:
 *   - tables (CSV): rows matched by a key column, not by position; columns compared by name, not by
 *     order; numbers within a tolerance; columns that are meant to change (an export time) ignored;
 *   - text: line by line, after masking parts that are meant to change (dates, ids).
 * An empty list means the documents match.
 */

export interface TableOptions {
  /** The column that identifies a row. Without it, rows are compared by position. */
  key?: string;
  /** Columns left out of the comparison. */
  ignore?: string[];
  /** Largest difference between two numbers that still counts as equal (default 0). */
  tolerance?: number;
}

const NUMBER = /^-?\d+(\.\d+)?$/;

function cellsDiffer(expected: string, actual: string, tolerance: number): boolean {
  if (NUMBER.test(expected.trim()) && NUMBER.test(actual.trim())) {
    return Math.abs(Number(expected) - Number(actual)) > tolerance + 1e-9;
  }
  return expected.trim() !== actual.trim();
}

type Row = Record<string, string>;

function columnsOf(rows: Row[], text: string): string[] {
  return rows[0] ? Object.keys(rows[0]) : (text.split(/\r?\n/)[0] ?? '').split(',').map((c) => c.trim());
}

/** Columns missing on either side, as sentences, and the columns both sides have. */
function compareColumns(expected: string[], actual: string[]): { differences: string[]; shared: string[] } {
  const have = new Set(actual);
  const differences = [
    ...expected.filter((c) => !have.has(c)).map((c) => `column ${c} is missing`),
    ...actual.filter((c) => !expected.includes(c)).map((c) => `column ${c} is not expected`),
  ];
  return { differences, shared: expected.filter((c) => have.has(c)) };
}

/** Differences between two CSV documents, as sentences. */
export function compareCsv(expectedText: string, actualText: string, options: TableOptions = {}): string[] {
  const expected = parseCsv(expectedText);
  const actual = parseCsv(actualText);
  const ignore = new Set(options.ignore ?? []);
  const tolerance = options.tolerance ?? 0;
  const kept = (columns: string[]) => columns.filter((c) => !ignore.has(c));
  const { differences, shared } = compareColumns(
    kept(columnsOf(expected, expectedText)),
    kept(columnsOf(actual, actualText)),
  );

  const label = (row: Row, index: number) => (options.key ? `row ${row[options.key]}` : `row ${index + 2}`);
  const byKey = (rows: Row[]) =>
    new Map(rows.map((row, i) => [options.key ? (row[options.key] ?? '') : String(i), { row, i }]));
  const want = byKey(expected);
  const got = byKey(actual);

  for (const [key, { row, i }] of want) {
    const other = got.get(key)?.row;
    if (!other) differences.push(`${label(row, i)} is missing`);
    else
      for (const c of shared.filter((c) => cellsDiffer(row[c] ?? '', other[c] ?? '', tolerance)))
        differences.push(`${label(row, i)}, column ${c}: expected ${row[c] ?? ''}, got ${other[c] ?? ''}`);
  }
  for (const [key, { row, i }] of got)
    if (!want.has(key)) differences.push(`${label(row, i)} is not expected`);
  return differences;
}

/** Differences between two text documents, line by line, after replacing each mask's matches. */
export function compareText(expected: string, actual: string, masks: RegExp[] = []): string[] {
  const normalise = (text: string) =>
    text
      .replaceAll('\r\n', '\n')
      .replace(/\n$/, '') // a final line break ends the last line; it does not start another
      .split('\n')
      .map((line) =>
        masks
          .reduce(
            (l, mask) =>
              l.replace(
                new RegExp(mask.source, mask.flags.includes('g') ? mask.flags : `${mask.flags}g`),
                '*',
              ),
            line,
          )
          .trimEnd(),
      );
  const want = normalise(expected);
  const got = normalise(actual);
  const differences: string[] = [];
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    if (want[i] === got[i]) continue;
    if (want[i] === undefined) differences.push(`line ${i + 1} is not expected: ${got[i]}`);
    else if (got[i] === undefined) differences.push(`line ${i + 1} is missing: ${want[i]}`);
    else differences.push(`line ${i + 1}: expected "${want[i]}", got "${got[i]}"`);
  }
  return differences;
}
