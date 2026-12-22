// The plain-English check for every page the docs site shows (`pnpm docs:plain`, and a CI step):
// no sentence over 30 words. Chapters on the template are checked more strictly by learning:writing;
// every other page has an allowance in plain-english-baseline.json, the count it had when the check
// began, which may only shrink. `--baseline` writes that file; `--list <file>` prints a page's long sentences.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareToBaseline, longSentencesIn } from './writing-lint-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOCS = path.join(ROOT, 'docs');
const BASELINE = 'scripts/learning/plain-english-baseline.json';

/** Pages the docs site builds from docs/, without the generated guide and the chapters learning:writing checks. */
function pages() {
  return fs
    .readdirSync(DOCS, { recursive: true })
    .map((file) => String(file).split(path.sep).join('/'))
    .filter((file) => file.endsWith('.md') && !file.startsWith('learning/repo-guide/'))
    .filter((file) => !/^Chapter-template: v1\s*$/m.test(fs.readFileSync(path.join(DOCS, file), 'utf8')))
    .map((file) => `docs/${file}`)
    .sort((a, b) => a.localeCompare(b));
}

const counts = {};
for (const file of pages()) {
  const count = longSentencesIn(fs.readFileSync(path.join(ROOT, file), 'utf8')).length;
  counts[file] = count;
}

const listIndex = process.argv.indexOf('--list');
if (listIndex !== -1) {
  const file = process.argv[listIndex + 1];
  for (const s of longSentencesIn(fs.readFileSync(path.join(ROOT, file), 'utf8')))
    console.log(`${file}:${s.line} — ${s.words} words: ${s.sentence}`);
  process.exit(0);
}

if (process.argv.includes('--baseline')) {
  const kept = Object.fromEntries(Object.entries(counts).filter(([, count]) => count > 0));
  fs.writeFileSync(path.join(ROOT, BASELINE), `${JSON.stringify(kept, null, 2)}\n`);
  console.log(`${BASELINE}: ${Object.keys(kept).length} pages with long sentences.`);
  process.exit(0);
}

const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, BASELINE), 'utf8'));
const withCounts = Object.fromEntries(
  Object.entries(counts).filter(([file, count]) => count > 0 || file in baseline),
);
const problems = compareToBaseline(withCounts, baseline, BASELINE);
for (const p of problems) console.error(p);
const total = Object.values(counts).reduce((a, b) => a + b, 0);
const clean = Object.values(counts).filter((c) => c === 0).length;
console.log(
  `docs:plain: ${Object.keys(counts).length} pages, ${clean} with no long sentence, ${total} long sentences allowed by the baseline; ${problems.length} problem(s).`,
);
process.exit(problems.length ? 1 : 0);
