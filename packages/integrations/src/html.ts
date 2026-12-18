import { headingOf, itemText, listKind, paragraphs } from './text';

/**
 * HTML, the rich text Azure Boards keeps in a work item's description, acceptance criteria and repro
 * steps, turned into plain text for the agents and back for what the platform writes. Reading walks
 * the tags once and keeps the text; writing escapes every character HTML gives a meaning to, so text
 * from a test run cannot add links, images or scripts to a work item.
 */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** One pass over the text, so `&amp;lt;` stays `&lt;` and is never decoded twice. */
function decode(text: string): string {
  return text.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

const BREAK_BLOCKS = new Set(['p', 'div', 'table', 'tr', 'blockquote', 'pre', 'section', 'article']);
const SKIPPED = new Set(['script', 'style', 'head', 'title']);
const ITEM_LINE = /^\s*(?:-|\d+\.) /;

/** Walks an HTML fragment's tags once, writing text with the line breaks the tags imply. */
class HtmlReader {
  private readonly out: string[] = [];
  private readonly lists: { ordered: boolean; next: number }[] = [];
  // Right after a list marker, a paragraph or div opening the item's text adds no line break.
  private itemStart = false;

  text(raw: string): void {
    const text = decode(raw).replace(/\s+/g, ' ');
    if (text.trim()) {
      this.out.push(this.itemStart ? text.trimStart() : text);
      this.itemStart = false;
    } else this.out.push(text);
  }

  tag(name: string, closing: boolean): void {
    if (name === 'br') this.out.push('\n');
    else if (/^h[1-6]$/.test(name)) this.out.push(closing ? '\n\n' : `\n\n${'#'.repeat(Number(name[1]))} `);
    else if (name === 'ul' || name === 'ol') this.list(name === 'ol', closing);
    else if (name === 'li') this.item(closing);
    else if (name === 'td' || name === 'th') this.out.push(closing ? ' | ' : '');
    else if (BREAK_BLOCKS.has(name) && !this.itemStart) this.out.push(this.blockBreak(name));
  }

  private blockBreak(name: string): string {
    return name === 'p' && !this.lists.length ? '\n\n' : '\n';
  }

  private list(ordered: boolean, closing: boolean): void {
    if (closing) this.lists.pop();
    else this.lists.push({ ordered, next: 1 });
    this.out.push('\n');
  }

  private item(closing: boolean): void {
    if (closing) return;
    const list = this.lists.at(-1);
    const marker = list?.ordered ? `${list.next++}. ` : '- ';
    this.out.push(`\n${'  '.repeat(Math.max(0, this.lists.length - 1))}${marker}`);
    this.itemStart = true;
  }

  result(): string {
    return tidy(this.out.join(''));
  }
}

/** Trims each line, drops the blank lines a list's paragraphs leave between its items. */
function tidy(text: string): string {
  const lines = text.split('\n').map((line) => {
    let trimmed = line.trimEnd();
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1).trimEnd();
    // A list item keeps its indent; any other line loses the spaces around its tags.
    return ITEM_LINE.test(trimmed) ? trimmed : trimmed.trimStart();
  });
  const isItem = (line: string | undefined) => line !== undefined && ITEM_LINE.test(line);
  const kept = lines.filter((line, n) => {
    if (line) return true;
    const before = lines.slice(0, n).findLast(Boolean);
    const after = lines.slice(n + 1).find(Boolean);
    return !(isItem(before) && isItem(after));
  });
  return kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Plain text from an HTML fragment: paragraphs and divs on their own lines, lists keep markers. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  const reader = new HtmlReader();
  const lower = html.toLowerCase();
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    const end = lt < 0 ? html.length : lt;
    if (end > i) reader.text(html.slice(i, end));
    const gt = lt < 0 ? -1 : html.indexOf('>', lt);
    // No tag left, or an unclosed one at the end, which is dropped with everything after it.
    if (gt < 0) break;
    i = gt + 1;
    const tag = /^<\s*(\/?)\s*([a-z][a-z0-9]*)/i.exec(html.slice(lt, gt + 1));
    if (!tag) continue;
    const name = (tag[2] as string).toLowerCase();
    const closing = tag[1] === '/';
    if (SKIPPED.has(name) && !closing) {
      const close = lower.indexOf(`</${name}`, i);
      i = close < 0 ? html.length : close;
    } else reader.tag(name, closing);
  }
  return reader.result();
}

/** Text with every character HTML gives a meaning to escaped. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * HTML from plain text, by the same rules as `textToAdf`: blank lines split paragraphs, `# ` starts a
 * heading, and lines starting `- ` or `1. ` become a list. Everything else is escaped text.
 */
export function textToHtml(value: string): string {
  const out: string[] = [];
  for (const lines of paragraphs(value)) {
    const heading = headingOf(lines[0]!);
    if (heading) out.push(`<h${heading.level}>${escapeHtml(heading.text)}</h${heading.level}>`);
    const rest = heading ? lines.slice(1) : lines;
    if (rest.length) out.push(blockToHtml(rest));
  }
  return out.join('');
}

function blockToHtml(lines: readonly string[]): string {
  const kind = listKind(lines);
  if (!kind) return `<p>${lines.map(escapeHtml).join('<br>')}</p>`;
  const tag = kind === 'bullet' ? 'ul' : 'ol';
  const items = lines.map((line) => `<li>${escapeHtml(itemText(line))}</li>`).join('');
  return `<${tag}>${items}</${tag}>`;
}
