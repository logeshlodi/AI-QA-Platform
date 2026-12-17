// Loaders: turn a PDF, a Word document or an HTML page into Markdown, so the Markdown chunker splits
// it at its headings like any guide in the repository (Phase 11, Sprint A5).
//
// pdf.js and mammoth are loaded only when a file of their kind is read, so the command line and the
// MCP server start as fast as before when there is no such file (and nothing under `docs/library/`
// is the default). Both are already in the repository for @aiqa/doc-compare.

/** File formats a loader converts, by extension. Anything else is read as UTF-8 text. */
export type LoadedFormat = 'pdf' | 'docx' | 'html';

/** A loaded file larger than this is skipped with a reason: a 200 MB scan is not documentation. */
export const MAX_LOADED_BYTES = 20 * 1024 * 1024;

/** The format a loader reads a path with, or undefined for a plain text file. */
export function loadedFormatOf(relPath: string): LoadedFormat | undefined {
  const ext = /\.([a-z]+)$/i.exec(relPath)?.[1]?.toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'html' || ext === 'htm') return 'html';
  return undefined;
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
};

/** Decodes the entities a page commonly uses; an unknown one is left as it is. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X'))
      return codePoint(Number.parseInt(name.slice(2), 16), whole);
    if (name.startsWith('#')) return codePoint(Number.parseInt(name.slice(1), 10), whole);
    return NAMED[name.toLowerCase()] ?? whole;
  });
}

function codePoint(n: number, fallback: string): string {
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : fallback;
}

/**
 * Drops tags until none is left. One pass can join the pieces around a removed tag into a new one
 * ("<scr<b>ipt>"), so the pass repeats until the text stops changing; any < or > left after that is
 * part of a broken tag. Entities are decoded afterwards, so an escaped "&lt;" in the text survives.
 */
function stripTags(html: string): string {
  let text = html;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<[^>]*>/g, '');
  } while (text !== previous);
  return text.replace(/[<>]/g, '');
}

/** One line of text from an element's inner HTML. */
const inline = (html: string) =>
  decodeEntities(stripTags(html.replace(/<br\s*\/?>/gi, ' ')))
    .replace(/\s+/g, ' ')
    .trim();

/**
 * An HTML page as Markdown: headings become `#` lines, list items `- ` lines, table rows cells joined
 * by ` | `, and every other block a paragraph. Scripts, styles, the head and navigation are dropped:
 * they are not what a reader reads. A page without an H1 gets its `<title>` as one, so its chunks
 * still have a heading path.
 */
export function htmlToMarkdown(html: string): string {
  const title = inline(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '');
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|svg|head|nav)\b[\s\S]*?<\/\1\s*>/gi, '');
  const lines: string[] = [];
  // Matches are taken left to right without overlap, so a table row is read before the paragraphs in
  // its cells, and a list item before any paragraph inside it.
  for (const match of body.matchAll(
    /<(h[1-6]|p|li|tr|pre|blockquote|dt|dd|figcaption)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi,
  )) {
    const tag = (match[1] as string).toLowerCase();
    const inner = match[2] as string;
    if (tag === 'tr') {
      const cells = [...inner.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]\s*>/gi)].map((c) =>
        inline(c[1] as string),
      );
      if (cells.some(Boolean)) lines.push(cells.join(' | '));
    } else if (tag === 'pre') {
      // Code keeps its line breaks, inside a fence so the Markdown chunker does not split it.
      const code = decodeEntities(stripTags(inner)).replace(/\s+$/, '');
      if (code.trim()) lines.push(['```', code, '```'].join('\n'));
    } else {
      const text = inline(inner);
      if (!text) continue;
      if (tag.startsWith('h')) lines.push(`${'#'.repeat(Number(tag[1]))} ${text}`);
      else if (tag === 'li') lines.push(`- ${text}`);
      else if (tag === 'blockquote') lines.push(`> ${text}`);
      else lines.push(text);
    }
  }
  if (title && !lines.some((l) => l.startsWith('# '))) lines.unshift(`# ${title}`);
  return lines.join('\n\n');
}

/**
 * A PDF's text as Markdown: its title (from the metadata, else the file name) as the H1 and one
 * `## Page n` section per page, so a citation says which page to open. pdf.js gives text in drawing
 * order; a line ends where pdf.js marks the end of a line.
 */
export async function pdfToMarkdown(bytes: Uint8Array, name: string): Promise<string> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // verbosity 0 keeps pdf.js's font warnings out of the indexer's output.
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const doc = await task.promise;
    const info = (await doc.getMetadata()).info as { Title?: unknown } | undefined;
    const title = typeof info?.Title === 'string' && info.Title.trim() ? info.Title.trim() : name;
    const sections = [`# ${title}`];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      let line = '';
      const lines: string[] = [];
      for (const item of content.items) {
        if (!('str' in item)) continue; // a marked-content boundary, not text
        line += item.str;
        if (item.hasEOL) {
          lines.push(line.trim());
          line = '';
        }
      }
      lines.push(line.trim());
      const text = lines.filter(Boolean).join('\n');
      if (text) sections.push(`## Page ${n}\n\n${text}`);
    }
    return sections.join('\n\n');
  } finally {
    await task.destroy();
  }
}

/** A Word document as Markdown, through mammoth's HTML, which follows the document's styles. */
export async function docxToMarkdown(bytes: Uint8Array): Promise<string> {
  const { default: mammoth } = await import('mammoth');
  const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
  return htmlToMarkdown(value);
}

/** The Markdown for a loaded file. `name` is the file's name, used when a PDF has no title. */
export async function loadAsMarkdown(format: LoadedFormat, bytes: Uint8Array, name: string): Promise<string> {
  switch (format) {
    case 'pdf':
      return pdfToMarkdown(bytes, name);
    case 'docx':
      return docxToMarkdown(bytes);
    case 'html':
      return htmlToMarkdown(Buffer.from(bytes).toString('utf8'));
  }
}
