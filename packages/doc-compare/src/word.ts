/**
 * Word documents (.docx), compared on their text and their structure: each block becomes one line
 * that names its kind ("H1 Order summary", "P Thank you …", "LI one item", "ROW sku | qty | price"),
 * so a paragraph that became a heading is a difference even when its words are the same. Mammoth
 * reads the document the way a screen reader would see it, from its styles, not its looks; fonts,
 * colours and spacing are not compared.
 */
import mammoth from 'mammoth';
import { compareLines, type TextOptions } from './text';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

/**
 * Drops tags until none is left. One pass can join the pieces around a removed tag into a new one
 * ("<scr<b>ipt>"), so the pass repeats until the text stops changing. Mammoth writes a literal < or
 * > as an entity, so any left after that are pieces of a broken tag and go too.
 */
const stripTags = (html: string) => {
  let text = html;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<[^>]*>/g, '');
  } while (text !== previous);
  return text.replace(/[<>]/g, '');
};

const plain = (html: string) =>
  stripTags(html.replace(/<br\s*\/?>/g, ' '))
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name]!)
    .replace(/\s+/g, ' ')
    .trim();

/** The document's blocks in order, one line each: kind, a space, then the text. */
export async function readWord(file: Buffer | Uint8Array): Promise<string[]> {
  const { value: html } = await mammoth.convertToHtml({ buffer: Buffer.from(file) });
  const blocks: string[] = [];
  // Matches are taken left to right without overlap, so a table row is read before the paragraphs in its cells.
  for (const match of html.matchAll(/<(h[1-6]|p|li|tr)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const kind = match[1]!.toUpperCase();
    if (kind === 'TR') {
      const cells = [...match[2]!.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => plain(c[1]!));
      blocks.push(`ROW ${cells.join(' | ')}`);
    } else {
      const text = plain(match[2]!);
      if (text) blocks.push(`${kind} ${text}`);
      // A picture sits inside a paragraph; it is a block of its own to a reader.
      for (const img of match[2]!.matchAll(/<img\b[^>]*>/g)) {
        const alt = /\balt="([^"]*)"/.exec(img[0])?.[1];
        blocks.push(`IMG ${alt ? plain(alt) : '(no alternative text)'}`);
      }
    }
  }
  return blocks;
}

/** Differences between two Word documents' text and structure, as sentences ("block 3: expected …"). */
export async function compareWord(
  expected: Buffer | Uint8Array,
  actual: Buffer | Uint8Array,
  options: TextOptions = {},
): Promise<string[]> {
  const [want, got] = await Promise.all([readWord(expected), readWord(actual)]);
  return compareLines(want.join('\n'), got.join('\n'), options).map((d) =>
    d.replace(/\bline (\d+)/g, 'block $1'),
  );
}
