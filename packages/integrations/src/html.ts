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

/** Plain text from an HTML fragment: paragraphs and divs on their own lines, lists keep markers. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  const out: string[] = [];
  const lists: { ordered: boolean; next: number }[] = [];
  // Right after a list marker, a paragraph or div opening the item's text adds no line break.
  let itemStart = false;
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    const end = lt < 0 ? html.length : lt;
    if (end > i) {
      const text = decode(html.slice(i, end)).replace(/\s+/g, ' ');
      if (text.trim()) itemStart = false;
      out.push(itemStart ? text.trimStart() : text);
    }
    if (lt < 0) break;
    const gt = html.indexOf('>', lt);
    // An unclosed tag at the end is dropped with everything after it.
    if (gt < 0) break;
    i = gt + 1;
    const tag = /^<\s*(\/?)\s*([a-z][a-z0-9]*)/i.exec(html.slice(lt, gt + 1));
    if (!tag) continue;
    const closing = tag[1] === '/';
    const name = (tag[2] as string).toLowerCase();
    if (SKIPPED.has(name) && !closing) {
      const close = html.toLowerCase().indexOf(`</${name}`, i);
      i = close < 0 ? html.length : close;
      continue;
    }
    if (name === 'br') out.push('\n');
    else if (/^h[1-6]$/.test(name)) out.push(closing ? '\n\n' : `\n\n${'#'.repeat(Number(name[1]))} `);
    else if (name === 'ul' || name === 'ol') {
      if (closing) lists.pop();
      else lists.push({ ordered: name === 'ol', next: 1 });
      out.push('\n');
    } else if (name === 'li' && !closing) {
      const list = lists.at(-1);
      const marker = list?.ordered ? `${list.next++}. ` : '- ';
      out.push(`\n${'  '.repeat(Math.max(0, lists.length - 1))}${marker}`);
      itemStart = true;
    } else if (name === 'td' || name === 'th') {
      if (closing) out.push(' | ');
    } else if (BREAK_BLOCKS.has(name) && !itemStart) out.push(name === 'p' && !lists.length ? '\n\n' : '\n');
  }

  const lines = out
    .join('')
    .split('\n')
    .map((line) => {
      const trimmed = line.replace(/\s*\|\s*$/, '').trimEnd();
      // A list item keeps its indent; any other line loses the spaces around its tags.
      return /^\s*(?:-|\d+\.) /.test(trimmed) ? trimmed.replace(/^ (?=\S)/, '') : trimmed.trimStart();
    });
  const isItem = (line: string | undefined) => line !== undefined && /^\s*(?:-|\d+\.) /.test(line);
  // A list stays on consecutive lines even when its items were paragraphs.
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
  for (const block of value.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((line) => line.trim() !== '');
    if (!lines.length) continue;
    const heading = /^(#{1,6})\s+(.*)$/.exec(lines[0]!);
    if (heading) {
      const level = heading[1]!.length;
      out.push(`<h${level}>${escapeHtml(heading[2]!)}</h${level}>`);
      lines.shift();
      if (!lines.length) continue;
    }
    const bullet = lines.every((l) => /^\s*[-*]\s+/.test(l));
    const ordered = lines.every((l) => /^\s*\d+[.)]\s+/.test(l));
    if (bullet || ordered) {
      const tag = bullet ? 'ul' : 'ol';
      const marker = bullet ? /^\s*[-*]\s+/ : /^\s*\d+[.)]\s+/;
      out.push(
        `<${tag}>${lines.map((l) => `<li>${escapeHtml(l.replace(marker, ''))}</li>`).join('')}</${tag}>`,
      );
    } else out.push(`<p>${lines.map(escapeHtml).join('<br>')}</p>`);
  }
  return out.join('');
}
