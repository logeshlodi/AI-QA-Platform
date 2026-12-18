/** Plain-text helpers the rich-text converters and the criteria reader share. */

/** The text's lines, with Windows line endings read as plain ones. */
export function linesOf(text: string): string[] {
  return text.replaceAll('\r\n', '\n').split('\n');
}

/** Blocks of non-blank lines, split where one or more blank lines stand between them. */
export function paragraphs(text: string): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  for (const line of linesOf(text)) {
    if (line.trim() === '') {
      if (current.length) out.push(current);
      current = [];
    } else current.push(line);
  }
  if (current.length) out.push(current);
  return out;
}

/** `# Title` as level and text, or undefined for any other line. */
export function headingOf(line: string): { level: number; text: string } | undefined {
  const hashes = /^#{1,6}/.exec(line)?.[0];
  if (!hashes || !/\s/.test(line.charAt(hashes.length))) return undefined;
  return { level: hashes.length, text: line.slice(hashes.length).trim() };
}

const BULLET = /^\s*[-*]\s/;
const NUMBERED = /^\s*\d+[.)]\s/;

/** The kind of list every line belongs to, or undefined when they are not all items of one kind. */
export function listKind(lines: readonly string[]): 'bullet' | 'ordered' | undefined {
  if (lines.every((l) => BULLET.test(l))) return 'bullet';
  if (lines.every((l) => NUMBERED.test(l))) return 'ordered';
  return undefined;
}

/** A list line without its marker. */
export function itemText(line: string): string {
  return line.replace(BULLET, '').replace(NUMBERED, '').trim();
}

/** Whether a line starts with a list marker. */
export function isListItem(line: string): boolean {
  return BULLET.test(line) || NUMBERED.test(line);
}
