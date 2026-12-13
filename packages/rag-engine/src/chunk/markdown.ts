// Markdown chunker: split at headings, then split long sections at paragraph breaks.
//
// Why headings: a section of a guide or an ADR is usually about one thing, so it makes a chunk that
// can be quoted on its own. Each chunk keeps its heading path ("Troubleshooting > AI features"),
// because a paragraph without its heading often loses what it is about.

export interface TextChunk {
  heading: string;
  text: string;
  /** 1-based line where the chunk starts. */
  line: number;
}

const FENCE = /^\s*(```|~~~)/;
// One space or tab after the hashes, then the rest of the line taken whole. Trailing `#`s and spaces
// are stripped by `headingText`, not by the regex: `(.*?)\s*#*\s*$` backtracks polynomially on a line
// of many spaces (CodeQL js/polynomial-redos), and repo files are input we don't control.
const HEADING = /^(#{1,3})[ \t](.*)$/;

function headingText(rest: string): string {
  let end = rest.length;
  while (end > 0 && /\s/.test(rest.charAt(end - 1))) end--;
  while (end > 0 && rest.charAt(end - 1) === '#') end--;
  return rest.slice(0, end).trim();
}

interface Section {
  heading: string;
  line: number;
  lines: string[];
}

/**
 * Splits Markdown into chunks of at most about `maxChars` characters. Headings of levels 1 to 3 start
 * a section; deeper headings stay inside their section. Code fences are never split and a `#` inside
 * one is not a heading. A single paragraph longer than `maxChars` stays whole: cutting a code block or
 * a table mid-way gives the model half an example.
 */
export function chunkMarkdown(text: string, maxChars = 1500): TextChunk[] {
  const sections: Section[] = [];
  const trail: string[] = [];
  let current: Section = { heading: '', line: 1, lines: [] };
  let inFence = false;

  text.split(/\r?\n/).forEach((line, index) => {
    if (FENCE.test(line)) inFence = !inFence;
    const match = inFence ? null : HEADING.exec(line);
    if (!match) {
      current.lines.push(line);
      return;
    }
    if (current.lines.join('').trim()) sections.push(current);
    const level = (match[1] as string).length;
    trail.length = level - 1;
    trail[level - 1] = headingText(match[2] as string);
    current = { heading: trail.filter(Boolean).join(' > '), line: index + 1, lines: [line] };
  });
  if (current.lines.join('').trim()) sections.push(current);

  const chunks: TextChunk[] = [];
  for (const section of sections) {
    const body = section.lines.join('\n').trim();
    if (body.length <= maxChars) {
      chunks.push({ heading: section.heading, text: body, line: section.line });
      continue;
    }
    // Split at blank lines outside code fences, keeping track of the line each part starts on.
    const paragraphs: { text: string; line: number }[] = [];
    let buffer: string[] = [];
    let start = section.line;
    let fenced = false;
    section.lines.forEach((line, offset) => {
      if (FENCE.test(line)) fenced = !fenced;
      if (!fenced && !line.trim()) {
        if (buffer.join('').trim()) paragraphs.push({ text: buffer.join('\n').trim(), line: start });
        buffer = [];
        start = section.line + offset + 1;
        return;
      }
      if (buffer.length === 0) start = section.line + offset;
      buffer.push(line);
    });
    if (buffer.join('').trim()) paragraphs.push({ text: buffer.join('\n').trim(), line: start });

    let part: { text: string; line: number } | undefined;
    for (const paragraph of paragraphs) {
      if (part && part.text.length + paragraph.text.length + 2 > maxChars) {
        chunks.push({ heading: section.heading, ...part });
        part = undefined;
      }
      part = part ? { text: `${part.text}\n\n${paragraph.text}`, line: part.line } : { ...paragraph };
    }
    if (part) chunks.push({ heading: section.heading, ...part });
  }
  return chunks;
}
