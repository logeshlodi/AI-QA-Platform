// Unit tests for comparing documents: text, tables, Excel, JSON and XML.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  compareCsv,
  compareExcel,
  compareImages,
  compareJson,
  compareLines,
  comparePdf,
  compareWord,
  compareXml,
  docMatchers,
  readPdf,
  readWord,
  type DocMatchers,
} from '../src';
import { pdf, png, word, workbook } from './builders';

expect.extend(docMatchers);
declare module 'vitest' {
  // The matchers add to Vitest's own interface; T is Vitest's and must be declared to merge with it.
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars
  interface Matchers<R extends void | Promise<void>, T> extends DocMatchers<R> {}
}

describe('text', () => {
  it('reports an added line once, not every line after it', () => {
    expect(compareLines('a\nb\nc', 'a\nnew\nb\nc')).toEqual(['line 2 is not expected: "new"']);
    expect(compareLines('a\nb\nc', 'a\nc')).toEqual(['a line is missing before line 2: "b"']);
  });

  it('reports a changed line as one difference, and masks what is meant to change', () => {
    expect(compareLines('total 5\nrun at 10:00', 'total 6\nrun at 11:42', { masks: [/\d\d:\d\d/] })).toEqual([
      'line 1: expected "total 5", got "total 6"',
    ]);
  });

  it('compares word by word when line breaks move, and drops lines meant to differ', () => {
    expect(
      compareLines('one two\nthree\npage 1 of 2', 'one\ntwo three\npage 1 of 3', {
        words: true,
        drop: [/^page \d+ of \d+$/],
      }),
    ).toEqual([]);
    expect(compareLines('one two three', 'one too three', { words: true })).toEqual([
      'word 2: expected "two", got "too"',
    ]);
  });

  it('cuts out a repeated header wherever it lands, even joined to a row', () => {
    const header = /Name\s*Qty/;
    expect(
      compareLines('Name Qty\napple 1\npear 2', 'Name Qty\napple 1 Name Qty\npear 2', {
        words: true,
        remove: [header],
      }),
    ).toEqual([]);
  });
});

describe('tables', () => {
  it('matches rows by key and columns by name, within a tolerance, ignoring the columns that change', () => {
    const expected = 'sku,price,exportedAt\nA,1.00,2026-01-01\nB,2.00,2026-01-01\n';
    const actual = 'exportedAt,price,sku\n2026-12-14,2.004,B\n2026-12-14,1.00,A\n';
    expect(compareCsv(expected, actual, { key: 'sku', ignore: ['exportedAt'], tolerance: 0.01 })).toEqual([]);
  });

  it('names the row, the column and both values', () => {
    expect(compareCsv('sku,price\nA,1.00\nB,2', 'sku,price\nA,1.50\nC,3', { key: 'sku' })).toEqual([
      'row A, column price: expected 1.00, got 1.50',
      'row B is missing',
      'row C is not expected',
    ]);
  });

  it('compares a header-only export by its columns', () => {
    expect(compareCsv('sku,price\n', 'sku,cost\n')).toEqual([
      'column price is missing',
      'column cost is not expected',
    ]);
  });

  it('uses a column’s own tolerance before the general one', () => {
    expect(
      compareCsv('k,a,b\n1,10,10', 'k,a,b\n1,10.4,10.4', { tolerance: 0.5, tolerances: { b: 0.1 } }),
    ).toEqual(['row 1, column b: expected 10, got 10.4']);
  });
});

describe('Excel', () => {
  it('compares sheet by sheet, cell by cell, by value', async () => {
    const day = new Date('2026-12-01T00:00:00Z');
    const expected = await workbook({
      Runs: [
        ['id', 'passed', 'day'],
        ['r1', 10, day],
      ],
      About: [['k'], ['v']],
    });
    const actual = await workbook({
      Runs: [
        ['id', 'passed', 'day'],
        ['r1', 9, day],
      ],
      Extra: [['k']],
    });
    expect(await compareExcel(expected, actual, { key: 'id' })).toEqual([
      'sheet Runs: row r1, column passed: expected 10, got 9',
      'sheet About is missing',
      'sheet Extra is not expected',
    ]);
  });

  it('applies per sheet options', async () => {
    const expected = await workbook({
      Runs: [
        ['id', 'at'],
        ['r1', 'old'],
      ],
    });
    const actual = await workbook({
      Runs: [
        ['id', 'at'],
        ['r1', 'new'],
      ],
    });
    expect(await compareExcel(expected, actual, { perSheet: { Runs: { ignore: ['at'] } } })).toEqual([]);
  });
});

describe('JSON and XML', () => {
  it('names each path that differs, and skips the ignored ones, with wildcards', () => {
    const expected = { order: { id: 'a', total: 25, lines: [{ id: 'x', sku: 'A' }], updatedAt: 1 } };
    const actual = {
      order: {
        id: 'b',
        total: 24,
        lines: [
          { id: 'y', sku: 'A' },
          { id: 'z', sku: 'B' },
        ],
        extra: true,
      },
    };
    expect(
      compareJson(expected, actual, { ignore: ['order.id', 'order.lines[*].id', '**.updatedAt'] }),
    ).toEqual([
      'order.total: expected 25, got 24',
      'order.lines[1] is not expected',
      'order.extra is not expected',
    ]);
  });

  it('compares arrays as sets when asked, and numbers within a tolerance', () => {
    expect(compareJson({ a: [1, 2, 3] }, { a: [3, 1, 2] }, { unorderedArrays: true })).toEqual([]);
    expect(compareJson({ a: 1.0 }, { a: 1.004 }, { tolerance: 0.01 })).toEqual([]);
  });

  it('compares XML elements, attributes and text', () => {
    const e = '<?xml version="1.0"?><order id="1"><line sku="A">2</line><line sku="B">1</line></order>';
    const a = '<order id="2"><line sku="A">2</line><line sku="C">1</line></order>';
    expect(compareXml(e, a, { ignore: ['order.@id'] })).toEqual([
      'order.line[1].@sku: expected "B", got "C"',
    ]);
  });
});

describe('images', () => {
  const red: [number, number, number] = [200, 30, 30];
  const white: [number, number, number] = [255, 255, 255];

  it('counts differing pixels and allows a share of them', () => {
    const a = png(40, 40, white);
    const b = png(40, 40, white, { x: 0, y: 0, w: 4, h: 4, colour: red });
    const strict = compareImages(a, b);
    expect(strict.diffPixels).toBe(16);
    expect(strict.differences[0]).toMatch(
      /^the image: 16 pixels differ \(1\.00 %, at most 0\.00 % allowed\)/,
    );
    expect(compareImages(a, b, { maxDiffRatio: 0.02 }).differences).toEqual([]);
  });

  it('judges by perception when asked: a small change passes, a large one does not', () => {
    const a = png(64, 64, white);
    expect(
      compareImages(a, png(64, 64, white, { x: 0, y: 0, w: 2, h: 2, colour: red }), { minSimilarity: 0.95 })
        .differences,
    ).toEqual([]);
    expect(
      compareImages(a, png(64, 64, white, { x: 0, y: 0, w: 40, h: 40, colour: red }), { minSimilarity: 0.95 })
        .differences[0],
    ).toMatch(/similarity 0\.\d+, at least 0\.95 needed/);
  });

  it('says when the sizes differ', () => {
    expect(compareImages(png(10, 10, white), png(12, 10, white)).differences).toEqual([
      'the image: expected 10 × 10 pixels, got 12 × 10',
    ]);
  });
});

describe('PDF', () => {
  const base = { title: 'Run report', author: 'AI-QA', pages: [['Runs: 3', 'Passed: 2'], ['Page two']] };

  it('reads text, metadata, page sizes and fonts', async () => {
    const info = await readPdf(await pdf(base));
    expect(info.pageCount).toBe(2);
    expect(info.pages[0]).toContain('Runs: 3');
    expect(info.metadata).toMatchObject({ Title: 'Run report', Author: 'AI-QA' });
    expect(info.pageSizes).toEqual(['300 × 200', '300 × 200']);
    // pdf-lib uses the standard 14 fonts without embedding them.
    expect(info.fonts).toEqual([{ name: 'Helvetica', embedded: false }]);
    expect(info.tagged).toBe(false);
  });

  it('matches itself, and names text, metadata, font and page differences', async () => {
    expect(await comparePdf(await pdf(base), await pdf(base))).toEqual([]);
    const changed = await pdf({
      ...base,
      title: 'Other',
      font: 'Courier',
      pages: [['Runs: 3', 'Passed: 1']],
    });
    expect(await comparePdf(await pdf(base), changed)).toEqual([
      'pages: expected 2, got 1',
      'metadata Title: expected Run report, got Other',
      'page 1, line 2: expected "Passed: 2", got "Passed: 1"',
      'font Helvetica (not embedded) is missing',
      'font Courier (not embedded) is not expected',
    ]);
  });

  it('compares the whole text as one when page breaks may move, and can leave pages out', async () => {
    const twoPages = await pdf({ ...base, pages: [['Runs: 3'], ['Passed: 2', 'Page two']] });
    const onePage = await pdf({ ...base, pages: [['Runs: 3', 'Passed: 2', 'Page two']] });
    expect(await comparePdf(twoPages, onePage, { textByPage: false, pages: false })).toEqual([]);
  });

  it('compares pages as pictures', async () => {
    const differences = await comparePdf(
      await pdf(base),
      await pdf({ ...base, pages: [['Runs: 8', 'Passed: 2'], ['Page two']] }),
      {
        text: false,
        visual: { maxDiffRatio: 0 },
      },
    );
    expect(differences).toHaveLength(1);
    expect(differences[0]).toMatch(/^page 1 picture: \d+ pixels differ/);
  }, 30_000);
});

describe('Word', () => {
  it('reads blocks with their kind', async () => {
    expect(
      await readWord(
        await word([{ h1: 'Order' }, { p: 'Thanks & bye' }, { li: 'one' }, { row: ['sku', 'qty'] }]),
      ),
    ).toEqual(['H1 Order', 'P Thanks & bye', 'LI one', 'ROW sku | qty']);
  });

  it('sees a paragraph that became a heading, even with the same words', async () => {
    expect(
      await compareWord(
        await word([{ h1: 'Order' }, { p: 'Total' }]),
        await word([{ h1: 'Order' }, { h1: 'Total' }]),
      ),
    ).toEqual(['block 2: expected "P Total", got "H1 Total"']);
  });
});

describe('matchers and baselines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doc-compare-'));
  const ci = process.env.CI;
  afterEach(() => {
    process.env.CI = ci;
    delete process.env.AIQA_UPDATE_BASELINES;
  });

  it('records a missing baseline locally, then compares against it', async () => {
    delete process.env.CI;
    const baseline = path.join(dir, 'export.csv');
    await expect('sku,qty\nA,1\n').toMatchCsv(baseline);
    expect(fs.readFileSync(baseline, 'utf8')).toBe('sku,qty\nA,1\n');
    await expect('sku,qty\nA,1\n').toMatchCsv(baseline);
    await expect(expect('sku,qty\nA,2\n').toMatchCsv(baseline)).rejects.toThrow(
      /the CSV differs from the baseline in 1 way:\n {2}- row 1, column qty: expected 1, got 2/,
    );
  });

  it('fails on CI when the baseline is missing', async () => {
    process.env.CI = 'true';
    await expect(expect('{}').toMatchJsonDocument(path.join(dir, 'missing.json'))).rejects.toThrow(
      /the baseline is missing/,
    );
  });

  it('reads a file given as { path }, and content given directly', async () => {
    const file = path.join(dir, 'a.json');
    fs.writeFileSync(file, '{"a":1}');
    await expect({ path: file }).toMatchJsonDocument('{"a":1}');
    await expect('<a>1</a>').not.toMatchXml('<a>2</a>');
  });
});
