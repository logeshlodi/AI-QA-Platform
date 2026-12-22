// The chapter lint's pure part (the learning track): it checks one Markdown chapter against the
// layout in docs/learning/chapter-template.md and lists what is missing, in the repository's
// error template. chapter-lint.mjs reads the files; scripts/tests/learning.test.ts tests this.

/** The line that marks a chapter as following the template, so older chapters are not checked yet. */
export const TEMPLATE_MARKER = /^Chapter-template: v1\s*$/m;

/** The fields the "About this chapter" list must name, in bold. */
export const ABOUT_FIELDS = ['Read time', 'Difficulty', 'Prerequisites', 'Learning objectives'];

/** The headings every "## Concept:" section must have, in this order. */
export const CONCEPT_HEADINGS = [
  'What it is',
  'Why we need it',
  'Simple explanation',
  'Analogy',
  'Diagram',
  'Real-world example',
  'Enterprise and production example',
  'In this repository',
  'When to use it and when not to',
  'Advantages and disadvantages',
  'Common mistakes',
  'Best practices',
  'Production recommendations',
  'Told three ways',
  'Questions',
];

/** The voices "Told three ways" must give, in bold. */
export const THREE_WAYS = ['To a junior engineer', 'To a senior engineer', 'In an interview'];

/** The sections after the last concept, in this order. */
export const FOOTER_HEADINGS = [
  'Exercises',
  'Hands-on lab',
  'Mini project',
  'Quiz',
  'Flashcards',
  'Summary',
  'Revision',
  'See also',
];

/**
 * The chapter's headings and the text under each, ignoring lines inside code fences and HTML
 * comments (a "## " inside a code sample is not a heading).
 */
export function sectionsOf(markdown) {
  const sections = [];
  let current = { level: 0, title: '', line: 1, body: [] };
  let fenced = false;
  let commented = false;
  markdown.split('\n').forEach((line, index) => {
    if (!fenced && line.includes('<!--')) commented = !line.includes('-->');
    else if (commented) {
      if (line.includes('-->')) commented = false;
      return;
    }
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    // A heading is #-signs, a space and its title; trailing spaces and closing #-signs are trimmed
    // after the match, which keeps the expression linear.
    const heading = !fenced && /^(#{1,6}) (.+)$/.exec(line);
    if (heading) {
      sections.push(current);
      const title = heading[2].trim().replace(/\s#+$/, '').trim();
      current = { level: heading[1].length, title, line: index + 1, body: [] };
    } else current.body.push(line);
  });
  sections.push(current);
  return sections.map((s) => ({ ...s, body: s.body.join('\n') }));
}

/** Whether `wanted` appear in `found` in the same order (others may sit between them). */
function missingInOrder(found, wanted) {
  let at = 0;
  const missing = [];
  for (const title of wanted) {
    const index = found.indexOf(title, at);
    if (index === -1) missing.push(title);
    else at = index + 1;
  }
  return missing;
}

/** What a chapter lacks, as error lines; empty when it follows the template (or is not marked). */
export function lintChapter(file, markdown) {
  if (!TEMPLATE_MARKER.test(markdown)) return [];
  const problems = [];
  const report = (line, what, fix) =>
    problems.push(
      `${file}:${line} — ${what} breaks "chapter template": readers lose the part every chapter promises them. ${fix}.`,
    );
  const sections = sectionsOf(markdown);
  const h2 = sections.filter((s) => s.level === 2);

  const about = h2.find((s) => s.title === 'About this chapter');
  if (!about)
    report(1, 'no "## About this chapter" section', 'Add it, as in docs/learning/chapter-template.md');
  else
    for (const field of ABOUT_FIELDS)
      if (!about.body.includes(`**${field}:**`))
        report(about.line, `"About this chapter" has no ${field}`, `Add a "- **${field}:** …" line`);

  const concepts = h2.filter((s) => s.title.startsWith('Concept:'));
  if (concepts.length === 0) report(1, 'no "## Concept: …" section', 'Add at least one');
  for (const concept of concepts) {
    const start = sections.indexOf(concept);
    const end = sections.findIndex((s, i) => i > start && s.level <= 2);
    const parts = sections.slice(start + 1, end === -1 ? undefined : end).filter((s) => s.level === 3);
    const missing = missingInOrder(
      parts.map((s) => s.title),
      CONCEPT_HEADINGS,
    );
    for (const title of missing)
      report(
        concept.line,
        `"${concept.title}" has no "### ${title}" (or it is out of order)`,
        `Add "### ${title}" in the template's order`,
      );
    const diagram = parts.find((s) => s.title === 'Diagram');
    if (diagram && !/```mermaid/.test(diagram.body))
      report(
        diagram.line,
        `"${concept.title}" › Diagram has no Mermaid block`,
        'Draw it in a ```mermaid fence',
      );
    const ways = parts.find((s) => s.title === 'Told three ways');
    if (ways)
      for (const voice of THREE_WAYS)
        if (!ways.body.includes(`**${voice}:**`))
          report(
            ways.line,
            `"${concept.title}" › Told three ways has no "${voice}"`,
            `Add a "- **${voice}:** …" line`,
          );
  }

  const lastConcept = concepts.at(-1);
  const after = lastConcept ? h2.slice(h2.indexOf(lastConcept) + 1) : h2;
  for (const title of missingInOrder(
    after.map((s) => s.title),
    FOOTER_HEADINGS,
  ))
    report(
      lastConcept?.line ?? 1,
      `no "## ${title}" after the concepts (or it is out of order)`,
      `Add "## ${title}" in the template's order`,
    );
  return problems;
}
