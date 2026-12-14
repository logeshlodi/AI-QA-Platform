/**
 * PDFs, read with pdf.js and compared on what a reader and an assistive technology get from them:
 *   - text, page by page, with a line diff (text.ts) after masking what is meant to change;
 *   - each page as a picture, rendered at a fixed scale and compared by pixels or perception (images.ts);
 *   - metadata: title, author, subject, keywords, creator, producer, language, page count and sizes;
 *   - fonts: which fonts each page uses and whether each is embedded (one that is not depends on the
 *     reader's machine to look right);
 *   - accessibility: whether the PDF is tagged, and the structure its tags give (headings, paragraphs,
 *     lists, tables, figures with their alternative text).
 */
import { getDocument, OPS, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { compareImages, type ImageOptions } from './images';
import { compareLines, type TextOptions } from './text';

export interface PdfFont {
  name: string;
  embedded: boolean;
}

export interface PdfStructure {
  role: string;
  alt?: string;
}

export interface PdfInfo {
  metadata: Record<string, string>;
  pageCount: number;
  /** Width × height of each page, in points, rounded. */
  pageSizes: string[];
  /** Each page's text, one line per line of the page. */
  pages: string[];
  fonts: PdfFont[];
  tagged: boolean;
  /** The structure tree in reading order (the document's own roles: H1, P, L, Table, Figure …). */
  structure: PdfStructure[];
}

export interface PdfOptions {
  text?: TextOptions | false;
  /**
   * Compare the text page by page (default true). False compares the whole document's text as one,
   * for a PDF whose page breaks move with the fonts of the machine that printed it.
   */
  textByPage?: boolean;
  /** Compare the page count and page sizes (default true). */
  pages?: boolean;
  /** Metadata fields left out (default: CreationDate and ModDate, which change on every render). */
  ignoreMetadata?: string[];
  fonts?: boolean;
  /** Compare tagging and the structure tree (default true). */
  tags?: boolean;
  /**
   * Structure roles left out of the comparison. Chromium tags the table header it repeats at the top
   * of each new page as NonStruct, so where the page breaks fall decides where those tags appear.
   */
  ignoreRoles?: string[];
  /** Compare each page as a picture (default false: rendering costs a second or so a page). */
  visual?: (ImageOptions & { scale?: number }) | false;
}

const META_FIELDS = [
  'Title',
  'Author',
  'Subject',
  'Keywords',
  'Creator',
  'Producer',
  'Language',
  'CreationDate',
  'ModDate',
];

/** The document and a way to free it (pdf.js keeps a worker and the bytes until told to stop). */
async function open(
  file: Buffer | Uint8Array,
): Promise<{ doc: PDFDocumentProxy; close: () => Promise<void> }> {
  // fontExtraProperties keeps each font's name; verbosity 0 keeps pdf.js's warnings out of test output.
  const task = getDocument({ data: new Uint8Array(file), verbosity: 0, fontExtraProperties: true });
  return { doc: await task.promise, close: () => task.destroy() };
}

/** The lines of one page: pdf.js gives text runs, each saying whether a line ends after it. */
async function pageText(doc: PDFDocumentProxy, number: number): Promise<string> {
  const content = await (await doc.getPage(number)).getTextContent();
  let text = '';
  for (const item of content.items) {
    if (!('str' in item)) continue;
    text += item.str + (item.hasEOL ? '\n' : '');
  }
  return text.trimEnd();
}

type StructNode = { role?: string; alt?: string; children?: StructNode[] };

function walkStructure(node: StructNode | null | undefined, out: PdfStructure[]): void {
  if (!node) return;
  if (node.role && node.role !== 'Root')
    out.push(node.alt ? { role: node.role, alt: node.alt } : { role: node.role });
  for (const child of node.children ?? []) walkStructure(child, out);
}

/** Everything comparePdf looks at, read once. */
export async function readPdf(file: Buffer | Uint8Array): Promise<PdfInfo> {
  const { doc, close } = await open(file);
  try {
    const { info } = (await doc.getMetadata()) as { info: Record<string, unknown> };
    const metadata: Record<string, string> = {};
    for (const field of META_FIELDS)
      if (typeof info[field] === 'string' && info[field]) metadata[field] = info[field];
    const pages: string[] = [];
    const pageSizes: string[] = [];
    const fonts = new Map<string, PdfFont>();
    const structure: PdfStructure[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const [, , w, h] = page.view;
      pageSizes.push(`${Math.round(w!)} × ${Math.round(h!)}`);
      pages.push(await pageText(doc, n));
      const ops = await page.getOperatorList();
      for (let i = 0; i < ops.fnArray.length; i++) {
        if (ops.fnArray[i] !== OPS.setFont) continue;
        const font = page.commonObjs.get(ops.argsArray[i][0]) as { name?: string; missingFile?: boolean };
        const name = (font.name ?? 'unnamed').replace(/^[A-Z]{6}\+/, ''); // a subset prefix, ABCDEF+Name
        fonts.set(name, { name, embedded: !font.missingFile });
      }
      walkStructure((await page.getStructTree()) as StructNode | null, structure);
    }
    const marked = (await doc.getMarkInfo()) as { Marked?: boolean } | null;
    return {
      metadata,
      pageCount: doc.numPages,
      pageSizes,
      pages,
      fonts: [...fonts.values()].sort((a, b) => a.name.localeCompare(b.name)),
      tagged: Boolean(marked?.Marked) || structure.length > 0,
      structure,
    };
  } finally {
    await close();
  }
}

/** Each page rendered to a PNG at `scale` (1 = 72 dots an inch). */
export async function renderPdfPages(file: Buffer | Uint8Array, scale = 1): Promise<Buffer[]> {
  const { doc, close } = await open(file);
  try {
    const out: Buffer[] = [];
    // In Node, pdf.js draws on @napi-rs/canvas through its own canvas factory.
    const factory = (
      doc as unknown as {
        canvasFactory: {
          create(w: number, h: number): { canvas: { toBuffer(type: 'image/png'): Buffer }; context: unknown };
        };
      }
    ).canvasFactory;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale });
      const { canvas, context } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvas: canvas as never, canvasContext: context as never, viewport }).promise;
      out.push(canvas.toBuffer('image/png'));
    }
    return out;
  } finally {
    await close();
  }
}

const fontLabel = (f: PdfFont) => `${f.name}${f.embedded ? '' : ' (not embedded)'}`;

/** Differences between two PDFs, as sentences, grouped by what they are about. */
export async function comparePdf(
  expected: Buffer | Uint8Array,
  actual: Buffer | Uint8Array,
  options: PdfOptions = {},
): Promise<string[]> {
  const [want, got] = await Promise.all([readPdf(expected), readPdf(actual)]);
  const differences: string[] = [];

  if (options.pages !== false) {
    if (want.pageCount !== got.pageCount)
      differences.push(`pages: expected ${want.pageCount}, got ${got.pageCount}`);
    want.pageSizes.forEach((size, i) => {
      const other = got.pageSizes[i];
      if (other && other !== size)
        differences.push(`page ${i + 1} size: expected ${size} pt, got ${other} pt`);
    });
  }

  const ignored = new Set(options.ignoreMetadata ?? ['CreationDate', 'ModDate']);
  for (const field of META_FIELDS) {
    if (ignored.has(field)) continue;
    const e = want.metadata[field];
    const a = got.metadata[field];
    if (e !== a) differences.push(`metadata ${field}: expected ${e ?? 'none'}, got ${a ?? 'none'}`);
  }

  if (options.text !== false && options.textByPage === false) {
    differences.push(
      ...compareLines(want.pages.join('\n'), got.pages.join('\n'), options.text ?? {}, 'text'),
    );
  } else if (options.text !== false) {
    const pages = Math.min(want.pageCount, got.pageCount);
    for (let i = 0; i < pages; i++)
      differences.push(...compareLines(want.pages[i]!, got.pages[i]!, options.text ?? {}, `page ${i + 1}`));
  }

  if (options.fonts !== false) {
    const have = new Map(got.fonts.map((f) => [f.name, f]));
    for (const font of want.fonts) {
      const other = have.get(font.name);
      if (!other) differences.push(`font ${fontLabel(font)} is missing`);
      else if (other.embedded !== font.embedded)
        differences.push(
          `font ${font.name}: expected ${font.embedded ? 'embedded' : 'not embedded'}, got ${other.embedded ? 'embedded' : 'not embedded'}`,
        );
    }
    for (const font of got.fonts)
      if (!want.fonts.some((f) => f.name === font.name))
        differences.push(`font ${fontLabel(font)} is not expected`);
  }

  if (options.tags !== false) {
    if (want.tagged !== got.tagged)
      differences.push(
        `tags: expected a ${want.tagged ? 'tagged' : 'untagged'} PDF, got a ${got.tagged ? 'tagged' : 'untagged'} one`,
      );
    const line = (s: PdfStructure) => (s.alt ? `${s.role} "${s.alt}"` : s.role);
    const ignoredRoles = new Set(options.ignoreRoles ?? []);
    const kept = (structure: PdfStructure[]) => structure.filter((s) => !ignoredRoles.has(s.role));
    differences.push(
      ...compareLines(
        kept(want.structure).map(line).join('\n'),
        kept(got.structure).map(line).join('\n'),
        {},
        'structure',
      ).map((d) => d.replace(/line (\d+)/, 'tag $1')),
    );
  }

  if (options.visual) {
    const scale = options.visual.scale ?? 1;
    const [a, b] = await Promise.all([renderPdfPages(expected, scale), renderPdfPages(actual, scale)]);
    for (let i = 0; i < Math.min(a.length, b.length); i++)
      differences.push(...compareImages(a[i]!, b[i]!, options.visual, `page ${i + 1} picture`).differences);
  }
  return differences;
}
