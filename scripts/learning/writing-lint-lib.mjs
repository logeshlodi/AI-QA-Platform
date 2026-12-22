// The writing rules' pure part (the learning track): short sentences, no unexplained abbreviation,
// and every glossary term linked to the glossary at its first use in a chapter. writing-lint.mjs
// reads the files; scripts/tests/learning.test.ts tests this. Problems use the repository's error
// template: what, rule, consequence, fix.

/** The longest sentence a chapter may have, in words. */
export const MAX_SENTENCE_WORDS = 30;

/** Upper-case words that are names or ids, not abbreviations a reader must have explained. */
const NOT_ABBREVIATIONS = new Set(['AGENTS', 'TODO', 'OK']);

/** The anchor a heading gets on GitHub and on the docs site (github-slugger's rule). */
export function slugOf(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** The glossary's entries: each `### Term`, with the forms of it from an `_Also: …_` line. */
export function parseGlossary(markdown) {
  const entries = [];
  for (const line of markdown.split('\n')) {
    const heading = /^### (.+?)\s*$/.exec(line);
    if (heading) {
      entries.push({ term: heading[1], slug: slugOf(heading[1]), forms: [heading[1]] });
      continue;
    }
    const also = /^_Also: (.+)_\s*$/.exec(line);
    if (also && entries.length > 0)
      entries.at(-1).forms.push(
        ...also[1]
          .split(',')
          .map((form) => form.trim())
          .filter(Boolean),
      );
  }
  return entries;
}

/**
 * The lines a reader reads as text: not code blocks, headings or HTML comments. Table rows and list
 * items count. Each comes with its line number.
 */
export function proseLines(markdown) {
  const out = [];
  let fenced = false;
  let commented = false;
  markdown.split('\n').forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return;
    if (commented) {
      if (line.includes('-->')) commented = false;
      return;
    }
    if (line.includes('<!--')) {
      commented = !line.includes('-->');
      return;
    }
    if (/^#{1,6}\s/.test(line) || /^\s*\|?\s*-{3,}/.test(line) || /^Chapter-template:/.test(line)) return;
    out.push({ text: line, line: index + 1 });
  });
  return out;
}

/** A line cut into plain text, inline code, and links (with their text and target). */
export function segmentsOf(line) {
  const segments = [];
  const pattern = /(`[^`]*`)|\[([^\]]*)\]\(([^)\s]*)\)/g;
  let at = 0;
  for (const match of line.matchAll(pattern)) {
    if (match.index > at) segments.push({ kind: 'text', text: line.slice(at, match.index) });
    if (match[1]) segments.push({ kind: 'code', text: match[1] });
    else segments.push({ kind: 'link', text: match[2], url: match[3] });
    at = match.index + match[0].length;
  }
  if (at < line.length) segments.push({ kind: 'text', text: line.slice(at) });
  return segments;
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** All matches of every glossary form in a piece of text, longest first where two overlap. */
function glossaryMatches(text, glossary) {
  const found = [];
  for (const entry of glossary)
    for (const form of entry.forms) {
      // An all-capital form (CI, PR) must match its case; a word matches in any case.
      const flags = /^[A-Z0-9/]+s?$/.test(form) ? 'g' : 'gi';
      const pattern = new RegExp(`(?<![\\w-])${escape(form)}(?![\\w-])`, flags);
      for (const m of text.matchAll(pattern))
        found.push({ entry, start: m.index, end: m.index + m[0].length, text: m[0] });
    }
  found.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const kept = [];
  for (const m of found) if (!kept.some((k) => m.start < k.end && k.start < m.end)) kept.push(m);
  return kept;
}

/** The text of a line with code replaced and link text kept, for counting words and finding sentences. */
function readable(line) {
  return segmentsOf(line)
    .map((s) => (s.kind === 'code' ? 'Code' : s.text))
    .join('')
    .replace(/<\/?(details|summary)>/g, ' ')
    .replace(/\*\*|(?<!\w)_|_(?!\w)/g, '');
}

/** Paragraphs, list items and table cells as units of text, each with the line it starts on. */
function units(lines) {
  const out = [];
  let current;
  for (const { text, line } of lines) {
    if (text.trim() === '') {
      current = undefined;
      continue;
    }
    // A table row is not a sentence: each cell is read on its own.
    if (text.trim().startsWith('|')) {
      for (const cell of readable(text).split('|')) if (cell.trim()) out.push({ line, text: cell });
      current = undefined;
      continue;
    }
    const starts = /^\s*([-*] |\d+\. )/.test(text) || /^\s*<details>/.test(text);
    if (!current || starts) {
      current = { line, text: '' };
      out.push(current);
    }
    current.text += ` ${readable(text)}`;
  }
  return out;
}

/** The sentences in a unit of text, split after ., ! or ? before a space. */
export function sentencesOf(text) {
  return text
    .split(/(?<=[.!?:;])\s+(?=[\p{Lu}\p{N}`"'([])/u)
    .map((s) => s.trim())
    .filter((s) => /\p{L}/u.test(s));
}

/** A word is counted when it has a letter or a digit in it. */
const wordCount = (sentence) => sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Problems in one chapter. `glossaryHref` is the relative path from the chapter to glossary.md. */
export function lintWriting(file, markdown, glossary, glossaryHref) {
  const problems = [];
  const report = (line, what, rule, consequence, fix) =>
    problems.push(`${file}:${line} — ${what} breaks "${rule}": ${consequence}. ${fix}.`);
  const lines = proseLines(markdown);

  for (const unit of units(lines))
    for (const sentence of sentencesOf(unit.text)) {
      const words = wordCount(sentence);
      if (words > MAX_SENTENCE_WORDS)
        report(
          unit.line,
          `a ${words}-word sentence ("${sentence.slice(0, 60)}…")`,
          'short sentences',
          `a beginner loses the thread past ${MAX_SENTENCE_WORDS} words`,
          'Split it in two',
        );
    }

  const seen = new Set();
  for (const { text, line } of lines) {
    for (const segment of segmentsOf(text)) {
      // A link to another page names that page ("Writing a test case"): not a use of the word.
      if (segment.kind === 'code' || (segment.kind === 'link' && !segment.url.includes('glossary.md')))
        continue;
      for (const m of glossaryMatches(segment.text, glossary)) {
        if (seen.has(m.entry.slug)) continue;
        seen.add(m.entry.slug);
        const linkedHere = segment.kind === 'link' && segment.url === `${glossaryHref}#${m.entry.slug}`;
        if (!linkedHere)
          report(
            line,
            `"${m.text}" (first use)`,
            'terms linked to the glossary at first use',
            'a reader who does not know the word has nowhere to look it up',
            `Link it: [${m.text}](${glossaryHref}#${m.entry.slug}), or run pnpm learning:writing --fix`,
          );
      }
    }
  }

  const known = new Set(glossary.flatMap((entry) => entry.forms));
  const explained = new Set();
  for (const { text, line } of lines) {
    const plain = segmentsOf(text)
      .filter((s) => s.kind !== 'code' && !(s.kind === 'link' && /^[./`]|https?:/.test(s.text)))
      .map((s) => s.text)
      .join(' ');
    for (const m of plain.matchAll(/(?<![\w.-])([A-Z][A-Z0-9]{1,6})s?(?![\w-])/g)) {
      const abbreviation = m[1];
      if (explained.has(abbreviation) || NOT_ABBREVIATIONS.has(abbreviation) || known.has(abbreviation))
        continue;
      explained.add(abbreviation);
      const after = plain.slice(m.index + m[0].length);
      const before = plain.slice(0, m.index);
      const expandedAfter = /^\s*\(\s*\p{L}/u.test(after);
      const expandedBefore = /\(\s*$/.test(before) && /^\s*\)/.test(after);
      if (!expandedAfter && !expandedBefore)
        report(
          line,
          `"${abbreviation}" (first use)`,
          'no unexplained abbreviation',
          'a beginner cannot guess what the letters stand for',
          `Write it out at first use, "${abbreviation} (…)" or "… (${abbreviation})", or add it to the glossary`,
        );
    }
  }
  return problems;
}

/** The chapter with the first use of each glossary term linked, where it is in plain text. */
export function fixWriting(markdown, glossary, glossaryHref) {
  const seen = new Set();
  const lineNumbers = new Set(proseLines(markdown).map((l) => l.line));
  return markdown
    .split('\n')
    .map((line, index) => {
      if (!lineNumbers.has(index + 1)) return line;
      return segmentsOf(line)
        .map((segment) => {
          if (segment.kind === 'code') return segment.text;
          if (segment.kind === 'link') {
            if (segment.url.includes('glossary.md'))
              for (const m of glossaryMatches(segment.text, glossary)) seen.add(m.entry.slug);
            return `[${segment.text}](${segment.url})`;
          }
          let out = '';
          let at = 0;
          for (const m of glossaryMatches(segment.text, glossary)) {
            if (seen.has(m.entry.slug)) continue;
            seen.add(m.entry.slug);
            out += `${segment.text.slice(at, m.start)}[${m.text}](${glossaryHref}#${m.entry.slug})`;
            at = m.end;
          }
          return out + segment.text.slice(at);
        })
        .join('');
    })
    .join('\n');
}
