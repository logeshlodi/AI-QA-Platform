# @aiqa/doc-compare

Holds a document against its baseline and says what differs, in words a reviewer can act on: "sheet
Runs: row ui-08, column Failed: expected 1, got 2", not "files differ".

| Format    | Compared                                                                                                                                                                              | Function                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| PDF       | text (page by page, or the whole document word by word), each page as a picture, metadata, page count and sizes, fonts and whether each is embedded, tags and the structure they give | `comparePdf`, `readPdf`     |
| Excel     | sheet by sheet, cell by cell: rows matched by a key, columns by name, numbers within a tolerance, columns left out; formulas by their result                                          | `compareExcel`              |
| CSV       | the same rules as Excel                                                                                                                                                               | `compareCsv`                |
| Word      | text and structure: headings, paragraphs, list items, table rows and pictures with their alternative text, in order                                                                   | `compareWord`, `readWord`   |
| JSON, XML | deep, every path, with ignored paths (`order.id`, `lines[*].id`, `**.updatedAt`), number tolerance, arrays as sets when asked                                                         | `compareJson`, `compareXml` |
| Images    | pixels (pixelmatch, a share allowed) or perception (SSIM, a minimum similarity)                                                                                                       | `compareImages`             |

Text is compared with a real diff, so one added line is one difference. Masks replace what is meant
to change (`masks: [/\d\d:\d\d/]`), and `drop` leaves out lines such as a running footer.

## Matchers

The same matchers work in Vitest and Playwright. What they receive can be the content, a Playwright
`Download`, or `{ path }`; the expected side can be the content or a file path.

```ts
import { expect as docExpect } from '@aiqa/doc-compare/playwright';

const [download] = await Promise.all([
  page.waitForEvent('download'),
  page.getByRole('link', { name: 'Download CSV' }).click(),
]);
await docExpect(download).toMatchCsv('tests/e2e/baselines/runs-ui.csv', { key: 'Run' });
await docExpect(pdf).toMatchPdf('baselines/run-report.pdf', { textByPage: false, text: { words: true } });
```

In Vitest: `expect.extend(docMatchers)`. The matchers are `toMatchPdf`, `toMatchExcel`, `toMatchCsv`,
`toMatchWord`, `toMatchJsonDocument`, `toMatchXml` and `toMatchImage`.

## Baselines

When the expected side names a file that does not exist yet, the matcher writes what it received
there and passes: the first local run records the baseline, for a person to open, review and commit.
On CI (`CI=true`) a missing baseline fails. `AIQA_UPDATE_BASELINES=1` rewrites the baselines a run
touches, for a change that is meant to alter the documents.

## Where it is used

- `apps/web/tests/e2e/exports.spec.ts`: the runs list as CSV and Excel downloads, and the e-mail that
  carries both files (read back from Mailpit).
- `packages/playwright-framework/tests/reporting/pdf-report.spec.ts`: the PDF run report.

## Notes

- PDFs are read with pdf.js and drawn with `@napi-rs/canvas` (prebuilt, no system libraries).
- Fonts differ between operating systems, so a PDF printed on Windows and one printed on Linux are
  compared by their words, not their line breaks, and pictures of pages are kept per system.
- pdf.js cannot read every glyph of a Type 3 font back as text. Chromium writes CFF (`.otf`) fonts
  that way, so on a machine whose system font is a CFF font some words come back incomplete.
