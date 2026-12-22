// Checks the writing rules in the learning chapters (`pnpm learning:writing`, and a CI step): short
// sentences, no unexplained abbreviation, every glossary term linked at first use. It checks the
// chapters on the template (a "Chapter-template: v1" line), except the template itself.
// `--fix` links the first use of each glossary term; the other rules need a person.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixWriting, lintWriting, parseGlossary } from './writing-lint-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'docs', 'learning');
const GLOSSARY = path.join(DIR, 'glossary.md');
const fix = process.argv.includes('--fix');

const glossary = parseGlossary(fs.readFileSync(GLOSSARY, 'utf8'));
const files = fs
  .readdirSync(DIR, { recursive: true })
  .map(String)
  .filter((file) => file.endsWith('.md') && !file.startsWith('repo-guide') && file !== 'chapter-template.md')
  .filter((file) => /^Chapter-template: v1\s*$/m.test(fs.readFileSync(path.join(DIR, file), 'utf8')));

let problems = 0;
for (const file of files) {
  const absolute = path.join(DIR, file);
  const href = path.relative(path.dirname(absolute), GLOSSARY).split(path.sep).join('/');
  const relative = path.posix.join('docs/learning', file.split(path.sep).join('/'));
  let text = fs.readFileSync(absolute, 'utf8');
  if (fix) {
    const fixed = fixWriting(text, glossary, href);
    if (fixed !== text) fs.writeFileSync(absolute, fixed);
    text = fixed;
  }
  for (const problem of lintWriting(relative, text, glossary, href)) {
    console.error(problem);
    problems += 1;
  }
}
console.log(
  `learning:writing: ${files.length} chapters, ${glossary.length} glossary entries, ${problems} problems.`,
);
if (problems > 0) process.exitCode = 1;
