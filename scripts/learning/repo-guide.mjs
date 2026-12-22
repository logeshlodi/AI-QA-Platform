#!/usr/bin/env node
// The folder and file guide (the learning track): one page per area of the repository, with why
// it exists, why the name, what breaks without it, who calls it, what it depends on, how it runs,
// its tree, and every file with its purpose, exports, imports, dependents and tests.
//
//   pnpm learning:guide           # write the pages to docs/learning/repo-guide/ (git-ignored)
//   pnpm learning:guide --check   # CI: every area has its hand-written entry, and no new file is
//                                 # without an opening comment saying what it is for
//
// The pages are generated, not committed, so a pull request that adds a file does not have to
// regenerate them; the docs site builds them fresh. What is committed, and checked, is what a
// generator cannot know: scripts/learning/folders.json (one entry per area) and the opening comment
// of each file. missing-purpose.json lists the files that had no such comment when the guide began;
// it may only shrink.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  areaOf,
  exportsOf,
  folderGraph,
  importsOf,
  isCovered,
  pageName,
  questionsOf,
  testsNamedFor,
  purposeOf,
  renderArea,
  resolveImport,
  summary,
  walkthroughOf,
  workspaceGraph,
} from './repo-guide-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'docs', 'learning', 'repo-guide');
const FOLDERS = path.join(ROOT, 'scripts', 'learning', 'folders.json');
const BASELINE = path.join(ROOT, 'scripts', 'learning', 'missing-purpose.json');
const FIELDS = ['why', 'name', 'ifDeleted', 'calledBy', 'flow'];

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((file) => file && fs.existsSync(path.join(ROOT, file)));
const covered = tracked.filter(isCovered).sort((a, b) => a.localeCompare(b));
const fileSet = new Set(covered);
const isCode = (file) => /\.(ts|tsx|mjs|cjs|js)$/.test(file);
const isTest = (file) => /(\.(test|spec|setup)\.[cm]?[jt]sx?$)|(^|\/)tests?\//.test(file);

/** Workspace package names to their area, for imports like '@aiqa/shared'. */
const packages = new Map();
// Each workspace package with the workspace packages it depends on, for the generated dependency graph.
const workspacePackages = [];
for (const file of tracked.filter((f) => /^(apps|packages)\/[^/]+\/package\.json$/.test(f))) {
  const json = JSON.parse(read(file));
  if (!json.name) continue;
  packages.set(json.name, path.posix.dirname(file));
  const deps = ['dependencies', 'devDependencies', 'peerDependencies'].flatMap((field) =>
    Object.entries(json[field] ?? {})
      .filter(([, version]) => String(version).startsWith('workspace:'))
      .map(([dep]) => dep),
  );
  workspacePackages.push({ name: json.name, dir: path.posix.dirname(file), deps });
}
const packageOf = (specifier) => {
  const name = specifier.startsWith('@')
    ? specifier.split('/').slice(0, 2).join('/')
    : specifier.split('/')[0];
  return packages.get(name);
};

const facts = new Map();
for (const file of covered) {
  const text = read(file);
  facts.set(file, {
    purpose: purposeOf(file, text),
    exports: isCode(file) ? exportsOf(text) : [],
    walkthrough: isCode(file) ? walkthroughOf(text) : [],
    questions: [],
    imports: isCode(file) ? importsOf(text) : [],
    usedBy: [],
    testedBy: [],
  });
}
// Each file's interview questions: the hand-written bank, and the chapter questions once they exist.
for (const bank of [
  'packages/interview-learning/src/bank.ts',
  'packages/interview-learning/src/chapter-questions.ts',
])
  if (fs.existsSync(path.join(ROOT, bank)))
    for (const q of questionsOf(read(bank)))
      for (const file of q.files) facts.get(file)?.questions.push({ id: q.id, question: q.question });
const areaDeps = new Map();
for (const [file, f] of facts) {
  const area = areaOf(file);
  for (const specifier of f.imports) {
    const target = resolveImport(file, specifier, fileSet);
    const targetArea = target ? areaOf(target) : packageOf(specifier);
    if (target) {
      const t = facts.get(target);
      (isTest(file) ? t.testedBy : t.usedBy).push(file);
    }
    if (targetArea && targetArea !== area) {
      if (!areaDeps.has(area)) areaDeps.set(area, new Set());
      areaDeps.get(area).add(targetArea);
    }
  }
}

// Tests named after a file count as examples of it in use, beside the tests that import it.
const testFiles = covered.filter(isTest);
for (const [file, f] of facts)
  if (!isTest(file))
    for (const t of testsNamedFor(file, testFiles)) if (!f.testedBy.includes(t)) f.testedBy.push(t);

const folders = JSON.parse(fs.readFileSync(FOLDERS, 'utf8'));
const baseline = new Set(JSON.parse(fs.readFileSync(BASELINE, 'utf8')).files);
const areas = [...new Set(covered.map(areaOf))].sort((a, b) => a.localeCompare(b));

if (process.argv.includes('--baseline')) {
  // Only to start the list: afterwards it may only shrink, by giving files their opening comment.
  const missing = covered.filter((file) => !facts.get(file).purpose);
  fs.writeFileSync(BASELINE, `${JSON.stringify({ files: missing }, null, 2)}\n`);
  console.log(`missing-purpose.json: ${missing.length} files`);
  process.exit(0);
}

if (process.argv.includes('--check')) {
  const problems = [];
  for (const area of areas) {
    const entry = folders[area];
    if (!entry) {
      problems.push(
        `${area} — no entry in scripts/learning/folders.json breaks "every folder has an entry": the guide cannot say why it exists or what breaks without it. Add an entry with ${FIELDS.join(', ')}.`,
      );
      continue;
    }
    for (const field of FIELDS)
      if (typeof entry[field] !== 'string' || entry[field].trim().length < 20)
        problems.push(
          `${area} (scripts/learning/folders.json) — "${field}" is missing or too short, which breaks "every folder has an entry": the page has a gap a reader needs. Write it in a sentence or two.`,
        );
  }
  for (const area of Object.keys(folders))
    if (!areas.includes(area))
      problems.push(
        `${area} (scripts/learning/folders.json) — an entry for an area with no files breaks "the guide matches the repository": it describes something that is gone. Remove the entry.`,
      );
  for (const file of covered)
    if (!facts.get(file).purpose && !baseline.has(file))
      problems.push(
        `${file}:1 — no opening comment breaks "a file starts with a comment saying what it is for" (AGENTS.md): the guide has no purpose to show for it. Start the file with a comment that says what it is for.`,
      );
  for (const file of baseline)
    if (!fileSet.has(file) || facts.get(file).purpose)
      problems.push(
        `${file} (scripts/learning/missing-purpose.json) — listed but ${fileSet.has(file) ? 'now has an opening comment' : 'no longer exists'}, which breaks "the list only shrinks": it hides the next file that loses one. Remove it from the list.`,
      );
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`\nlearning:guide --check: ${problems.length} problem(s).`);
    process.exit(1);
  }
  const missing = covered.filter((file) => !facts.get(file).purpose).length;
  console.log(
    `learning:guide --check: ${areas.length} areas with entries, ${covered.length} files, ${covered.length - missing} with a purpose, ${missing} still listed in missing-purpose.json.`,
  );
  process.exit(0);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const dependents = new Map();
for (const [area, deps] of areaDeps)
  for (const dep of deps) (dependents.get(dep) ?? dependents.set(dep, new Set()).get(dep)).add(area);
const index = [
  '# Folder and file guide',
  '',
  "Every area of the repository, why it exists and what breaks without it, and every file in it with what it is for, what it imports, what uses it and what tests it. Generated by `pnpm learning:guide`; the sentences come from `scripts/learning/folders.json` and from each file's opening comment.",
  '',
  '| Area | Why it exists | Files | Without a purpose yet |',
  '| --- | --- | --- | --- |',
];
for (const area of areas) {
  const files = covered.filter((file) => areaOf(file) === area);
  const entry = folders[area] ?? Object.fromEntries(FIELDS.map((f) => [f, '_No entry yet._']));
  fs.writeFileSync(
    path.join(OUT, pageName(area)),
    renderArea({
      area,
      entry,
      files,
      facts,
      dependsOn: [...(areaDeps.get(area) ?? [])].sort((a, b) => a.localeCompare(b)),
      dependents: [...(dependents.get(area) ?? [])].sort((a, b) => a.localeCompare(b)),
    }),
  );
  const missing = files.filter((file) => !facts.get(file).purpose).length;
  index.push(
    `| [${area}](${pageName(area)}) | ${summary(entry.why, 160).replaceAll('|', String.raw`\|`)} | ${files.length} | ${missing} |`,
  );
}
index.push(
  '',
  'Diagrams of the whole repository, generated from it: [workspace graph and folder structure](diagrams.md).',
);
fs.writeFileSync(path.join(OUT, 'README.md'), `${index.join('\n')}\n`);
fs.writeFileSync(
  path.join(OUT, 'diagrams.md'),
  [
    '# Workspace graph and folder structure',
    '',
    'Generated by `pnpm learning:guide` from the repository itself, so they are never out of date.',
    '',
    '## Workspace dependency graph',
    '',
    'Each box is a pnpm workspace package; an arrow points from a package to a workspace package its `package.json` depends on (`workspace:*`). Imports only go down: shared code at the bottom, apps at the top.',
    '',
    '```mermaid',
    workspaceGraph(workspacePackages),
    '```',
    '',
    '## Folder structure',
    '',
    'The top-level folders and the areas inside them; each area has its own page in this guide.',
    '',
    '```mermaid',
    folderGraph(areas),
    '```',
    '',
  ].join('\n'),
);
console.log(`learning:guide: ${areas.length} pages, ${covered.length} files, in docs/learning/repo-guide/`);
