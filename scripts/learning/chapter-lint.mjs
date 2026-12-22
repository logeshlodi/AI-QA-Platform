// Checks the learning chapters against docs/learning/chapter-template.md (`pnpm learning:lint`, and
// a CI step). Only chapters with a "Chapter-template: v1" line are checked, so the older chapters
// can move to the template one at a time; the template itself is always checked.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintChapter } from './chapter-lint-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'docs', 'learning');

const files = fs
  .readdirSync(DIR, { recursive: true })
  .map(String)
  .filter((file) => file.endsWith('.md') && !file.startsWith('repo-guide'));
let checked = 0;
const problems = [];
for (const file of files) {
  const text = fs.readFileSync(path.join(DIR, file), 'utf8');
  const relative = path.posix.join('docs/learning', file.split(path.sep).join('/'));
  if (/Chapter-template: v1/m.test(text)) checked += 1;
  problems.push(...lintChapter(relative, text));
}
for (const problem of problems) console.error(problem);
console.log(`learning:lint: ${checked} chapters on the template, ${problems.length} problems.`);
if (problems.length > 0 || checked === 0) process.exitCode = 1;
