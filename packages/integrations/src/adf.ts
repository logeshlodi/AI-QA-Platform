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

function inline(node: AdfNode): string {
  switch (node.type) {
    case 'text':
      return node.text ?? '';
    case 'hardBreak':
      return '\n';
    case 'mention':
      return String(node.attrs?.text ?? node.attrs?.id ?? '');
    case 'emoji':
      return String(node.attrs?.text ?? node.attrs?.shortName ?? '');
    case 'inlineCard':
    case 'blockCard':
      return String(node.attrs?.url ?? '');
    case 'date':
      return node.attrs?.timestamp ? new Date(Number(node.attrs.timestamp)).toISOString().slice(0, 10) : '';
    case 'status':
      return String(node.attrs?.text ?? '');
    default:
      return (node.content ?? []).map(inline).join('');
  }
}

/** The lines of a list of block nodes; list items keep their marker, nested lists are indented. */
function blocks(nodes: readonly AdfNode[], indent = ''): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    if (node.type === 'bulletList' || node.type === 'orderedList') {
      let n = Number(node.attrs?.order ?? 1);
      for (const item of node.content ?? []) {
        const marker = node.type === 'bulletList' ? '- ' : `${n++}. `;
        const [first = '', ...rest] = blocks(item.content ?? [], `${indent}  `);
        out.push(`${indent}${marker}${first.trimStart()}`, ...rest);
      }
    } else if (node.type === 'heading') {
      out.push(`${indent}${'#'.repeat(Number(node.attrs?.level ?? 1))} ${inline(node)}`);
    } else if (node.type === 'rule') {
      out.push(`${indent}---`);
    } else if (node.type === 'tableRow') {
      const cells = (node.content ?? []).map((cell) =>
        blocks(cell.content ?? [])
          .join(' ')
          .trim(),
      );
      out.push(`${indent}${cells.join(' | ')}`);
    } else if (!node.content || node.content.every((c) => INLINE.has(c.type))) {
      const value = inline(node);
      if (value) out.push(...value.split('\n').map((line) => indent + line));
    } else out.push(...blocks(node.content, indent));
  }
  return out;
}

/** Plain text from an ADF document (or a plain string, which older fields still hold). */
export function adfToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  const node = value as AdfNode;
  if (!node.content) return inline(node);
  // Blocks are separated by a blank line, except list items, which stay on consecutive lines.
  const parts: string[] = [];
  for (const child of node.content) {
    const lines = blocks([child]);
    if (lines.length) parts.push(lines.join('\n'));
  }
  return parts.join('\n\n').trim();
}

const text = (value: string): AdfNode[] => (value ? [{ type: 'text', text: value }] : []);

const paragraph = (lines: readonly string[]): AdfNode => ({
  type: 'paragraph',
  content: lines.flatMap((line, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...text(line)]),
});

/**
 * An ADF document from plain text: blank lines split paragraphs, `# ` starts a heading, and lines
 * starting `- ` or `1. ` become a list. Nothing in the text is read as markup otherwise, so text from
 * a test run cannot inject links or mentions into the issue.
 */
export function textToAdf(value: string): AdfDoc {
  const content: AdfNode[] = [];
  for (const block of value.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((line) => line.trim() !== '');
    if (!lines.length) continue;
    const heading = /^(#{1,6})\s+(.*)$/.exec(lines[0]!);
    if (heading) {
      content.push({ type: 'heading', attrs: { level: heading[1]!.length }, content: text(heading[2]!) });
      lines.shift();
      if (!lines.length) continue;
    }
    const bullet = lines.every((l) => /^\s*[-*]\s+/.test(l));
    const ordered = lines.every((l) => /^\s*\d+[.)]\s+/.test(l));
    if (bullet || ordered) {
      content.push({
        type: bullet ? 'bulletList' : 'orderedList',
        ...(ordered ? { attrs: { order: 1 } } : {}),
        content: lines.map((l) => ({
          type: 'listItem',
          content: [paragraph([l.replace(bullet ? /^\s*[-*]\s+/ : /^\s*\d+[.)]\s+/, '')])],
        })),
      });
    } else content.push(paragraph(lines));
  }
  return { type: 'doc', version: 1, content };
}
