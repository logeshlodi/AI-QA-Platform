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
    if (line.startsWith('### ')) {
      const term = line.slice(4).trim();
      entries.push({ term, slug: slugOf(term), forms: [term] });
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
    // Headings, table separator rows (| --- |) and the template marker are not prose.
    const separator = /^[\s|:-]+$/.test(line) && line.includes('---');
    if (/^#{1,6} /.test(line) || separator || line.startsWith('Chapter-template:')) return;
    out.push({ text: line, line: index + 1 });
  });
  return out;
}

/** A line cut into plain text, inline code, and links (with their text and target). */
export function segmentsOf(line) {
  const segments = [];
  // Inline code, or a link: [text](target). Each part stops at its own closing mark, so it cannot backtrack.
  const pattern = /(`[^`\n]*`)|\[([^\]\n]*)\]\(([^)\s]*)\)/g;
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

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** All matches of every glossary form in a piece of text, longest first where two overlap. */
function glossaryMatches(text, glossary) {
  const found = [];
  for (const entry of glossary)
    for (const form of entry.forms) {
      // An all-capital form (CI, PR) must match its case; a word matches in any case.
      const flags = /^[A-Z0-9/]+s?$/.test(form) ? 'g' : 'gi';
      const pattern = new RegExp(String.raw`(?<![\w-])${escape(form)}(?![\w-])`, flags);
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

/** The sentences in a unit of text, split after . ! ? : or ; (and a closing quote or bracket) before a space. */
export function sentencesOf(text) {
  return text
    .split(/(?<=[.!?:;]["'”’)\]]?)\s+(?=[\p{Lu}\p{N}`"'([])/u)
    .map((s) => s.trim())
    .filter((s) => /\p{L}/u.test(s));
}

/** A word is counted when it has a letter or a digit in it. */
const wordCount = (sentence) => sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Sentences over the limit, as [line, words, sentence]. */
function longSentences(lines) {
  const found = [];
  for (const unit of units(lines))
    for (const sentence of sentencesOf(unit.text)) {
      const words = wordCount(sentence);
      if (words > MAX_SENTENCE_WORDS) found.push({ line: unit.line, words, sentence });
    }
  return found;
}

/** The first use of each glossary term that is not a link to its entry. */
function unlinkedTerms(lines, glossary, glossaryHref) {
  const found = [];
  const seen = new Set();
  for (const { text, line } of lines)
    for (const segment of segmentsOf(text)) {
      // A link to another page names that page ("Writing a test case"): not a use of the word.
      const otherLink = segment.kind === 'link' && !segment.url.includes('glossary.md');
      if (segment.kind === 'code' || otherLink) continue;
      for (const m of glossaryMatches(segment.text, glossary)) {
        if (seen.has(m.entry.slug)) continue;
        seen.add(m.entry.slug);
        const href = `${glossaryHref}#${m.entry.slug}`;
        if (!(segment.kind === 'link' && segment.url === href)) found.push({ line, text: m.text, href });
      }
    }
  return found;
}

/** Whether an abbreviation is written out where it is first used: "SUT (system …)" or "… (SUT)". */
function writtenOut(before, after) {
  return /^\s*\(\s*\p{L}/u.test(after) || (/\(\s*$/.test(before) && /^\s*\)/.test(after));
}

/** The first use of each abbreviation that is neither written out nor in the glossary. */
function unexplainedAbbreviations(lines, glossary) {
  const found = [];
  const known = new Set(glossary.flatMap((entry) => entry.forms));
  const checked = new Set();
  for (const { text, line } of lines) {
    const plain = segmentsOf(text)
      .filter((s) => s.kind !== 'code' && !(s.kind === 'link' && /^(?:[./`]|https?:)/.test(s.text)))
      .map((s) => s.text)
      .join(' ');
    for (const m of plain.matchAll(/(?<![\w.-])([A-Z][A-Z0-9]{1,6})s?(?![\w-])/g)) {
      const abbreviation = m[1];
      if (checked.has(abbreviation) || NOT_ABBREVIATIONS.has(abbreviation) || known.has(abbreviation))
        continue;
      checked.add(abbreviation);
      if (!writtenOut(plain.slice(0, m.index), plain.slice(m.index + m[0].length)))
        found.push({ line, abbreviation });
    }
  }
  return found;
}

/** Problems in one chapter. `glossaryHref` is the relative path from the chapter to glossary.md. */
export function lintWriting(file, markdown, glossary, glossaryHref) {
  const lines = proseLines(markdown);
  const problem = (line, what, rule, consequence, fix) =>
    `${file}:${line} — ${what} breaks "${rule}": ${consequence}. ${fix}.`;
  return [
    ...longSentences(lines).map((s) =>
      problem(
        s.line,
        `a ${s.words}-word sentence ("${s.sentence.slice(0, 60)}…")`,
        'short sentences',
        `a beginner loses the thread past ${MAX_SENTENCE_WORDS} words`,
        'Split it in two',
      ),
    ),
    ...unlinkedTerms(lines, glossary, glossaryHref).map((t) =>
      problem(
        t.line,
        `"${t.text}" (first use)`,
        'terms linked to the glossary at first use',
        'a reader who does not know the word has nowhere to look it up',
        `Link it: [${t.text}](${t.href}), or run pnpm learning:writing --fix`,
      ),
    ),
    ...unexplainedAbbreviations(lines, glossary).map((a) =>
      problem(
        a.line,
        `"${a.abbreviation}" (first use)`,
        'no unexplained abbreviation',
        'a beginner cannot guess what the letters stand for',
        `Write it out at first use, "${a.abbreviation} (…)" or "… (${a.abbreviation})", or add it to the glossary`,
      ),
    ),
  ];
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

/** Sentences over the word limit in any Markdown page, for the plain-English check of all docs. */
export function longSentencesIn(markdown) {
  return longSentences(proseLines(markdown));
}

/**
 * Compares long-sentence counts per page with the baseline: a page may not get worse, a page not in
 * the baseline must have none, and a page that got better must lower its number, so the list only
 * shrinks. Returns problems in the what/rule/consequence/fix shape.
 */
export function compareToBaseline(counts, baseline, baselineFile) {
  const problems = [];
  for (const [file, count] of Object.entries(counts)) {
    const allowed = baseline[file] ?? 0;
    if (count > allowed)
      problems.push(
        `${file} — ${count} sentence(s) over ${MAX_SENTENCE_WORDS} words (allowed ${allowed}) breaks "plain English": long sentences lose a beginner. Split the new ones; \`pnpm docs:plain --list ${file}\` shows them.`,
      );
    else if (count < allowed)
      problems.push(
        `${file} (${baselineFile}) — now ${count}, listed as ${allowed}, breaks "the list only shrinks": the spare allowance would let a long sentence back in. Set it to ${count}${count ? '' : ' (remove the line)'}.`,
      );
  }
  for (const file of Object.keys(baseline))
    if (!(file in counts))
      problems.push(
        `${file} (${baselineFile}) — no such page any more, which breaks "the list only shrinks": the entry hides nothing and confuses readers. Remove it.`,
      );
  return problems;
}
