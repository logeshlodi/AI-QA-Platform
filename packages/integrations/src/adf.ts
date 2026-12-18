import { headingOf, itemText, listKind, paragraphs } from './text';

/**
 * Atlassian Document Format (ADF), the JSON tree Jira Cloud's REST API v3 uses for rich text, turned
 * into plain text for the agents and back for what the platform writes. Only the nodes a story or a
 * bug report needs are written; reading accepts any node and keeps the text inside it, so a story
 * with a table or a panel still reads as text.
 */

export interface AdfNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  /** Bold, links and the like; reading keeps the text and drops the mark. */
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: AdfNode[];
}

export interface AdfDoc extends AdfNode {
  type: 'doc';
  version: 1;
  content: AdfNode[];
}

const INLINE = new Set(['text', 'hardBreak', 'mention', 'emoji', 'inlineCard', 'date', 'status']);

/** The first of an attribute's names that holds text or a number, as text; never `[object Object]`. */
function attr(node: AdfNode, ...names: string[]): string {
  for (const name of names) {
    const value = node.attrs?.[name];
    if (typeof value === 'string' || typeof value === 'number') return String(value);
  }
  return '';
}

function dateText(node: AdfNode): string {
  const timestamp = Number(attr(node, 'timestamp'));
  return timestamp ? new Date(timestamp).toISOString().slice(0, 10) : '';
}

const INLINE_TEXT: Record<string, (node: AdfNode) => string> = {
  text: (node) => node.text ?? '',
  hardBreak: () => '\n',
  mention: (node) => attr(node, 'text', 'id'),
  emoji: (node) => attr(node, 'text', 'shortName'),
  inlineCard: (node) => attr(node, 'url'),
  blockCard: (node) => attr(node, 'url'),
  date: dateText,
  status: (node) => attr(node, 'text'),
};

function inline(node: AdfNode): string {
  const read = INLINE_TEXT[node.type];
  return read ? read(node) : (node.content ?? []).map(inline).join('');
}

function listLines(node: AdfNode, indent: string): string[] {
  const out: string[] = [];
  let n = Number(attr(node, 'order') || 1);
  for (const item of node.content ?? []) {
    const marker = node.type === 'bulletList' ? '- ' : `${n++}. `;
    const [first = '', ...rest] = blocks(item.content ?? [], `${indent}  `);
    out.push(indent + marker + first.trimStart(), ...rest);
  }
  return out;
}

function tableRowLine(node: AdfNode, indent: string): string {
  const cells = (node.content ?? []).map((cell) =>
    blocks(cell.content ?? [])
      .join(' ')
      .trim(),
  );
  return indent + cells.join(' | ');
}

/** The lines of one block node; list items keep their marker, nested lists are indented. */
function blockLines(node: AdfNode, indent: string): string[] {
  switch (node.type) {
    case 'bulletList':
    case 'orderedList':
      return listLines(node, indent);
    case 'heading':
      return [`${indent}${'#'.repeat(Number(attr(node, 'level') || 1))} ${inline(node)}`];
    case 'rule':
      return [`${indent}---`];
    case 'tableRow':
      return [tableRowLine(node, indent)];
  }
  if (node.content && !node.content.every((c) => INLINE.has(c.type))) return blocks(node.content, indent);
  const value = inline(node);
  return value ? value.split('\n').map((line) => indent + line) : [];
}

function blocks(nodes: readonly AdfNode[], indent = ''): string[] {
  return nodes.flatMap((node) => blockLines(node, indent));
}

/** Plain text from an ADF document (or a plain string, which older fields still hold). */
export function adfToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  const node = value as AdfNode;
  if (!node.content) return inline(node);
  // Top-level blocks are separated by a blank line; a list's items stay on consecutive lines.
  return node.content
    .map((child) => blocks([child]).join('\n'))
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

const text = (value: string): AdfNode[] => (value ? [{ type: 'text', text: value }] : []);

const paragraph = (lines: readonly string[]): AdfNode => ({
  type: 'paragraph',
  content: lines.flatMap((line, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...text(line)]),
});

function blockToAdf(lines: readonly string[]): AdfNode {
  const kind = listKind(lines);
  if (!kind) return paragraph(lines);
  return {
    type: kind === 'bullet' ? 'bulletList' : 'orderedList',
    ...(kind === 'ordered' ? { attrs: { order: 1 } } : {}),
    content: lines.map((l) => ({ type: 'listItem', content: [paragraph([itemText(l)])] })),
  };
}

/**
 * An ADF document from plain text: blank lines split paragraphs, `# ` starts a heading, and lines
 * starting `- ` or `1. ` become a list. Nothing in the text is read as markup otherwise, so text from
 * a test run cannot inject links or mentions into the issue.
 */
export function textToAdf(value: string): AdfDoc {
  const content: AdfNode[] = [];
  for (const lines of paragraphs(value)) {
    const heading = headingOf(lines[0]!);
    if (heading)
      content.push({ type: 'heading', attrs: { level: heading.level }, content: text(heading.text) });
    const rest = heading ? lines.slice(1) : lines;
    if (rest.length) content.push(blockToAdf(rest));
  }
  return { type: 'doc', version: 1, content };
}
