// pnpm case-study: writes the figures in docs/case-study.md, between its "figures" markers, so the
// numbers come from the repository and not from memory. Three kinds, kept apart so none passes for
// another:
//   - the platform's size, counted from the files git tracks;
//   - the Triage agent's rules on its 33 labelled failures, run here with no model;
//   - what only the laptop can measure, copied from the docs/STATUS.md write-up of each run
//     (scripts/case-study/measured.json), and the runs still to come, marked "to be measured".
// The docs workflows run it before they build the site, so the published page is always current;
// the copy in git is as of the last time someone ran it. pnpm case-study --check says whether it is.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { TRIAGE_CASES, triageByRules } from '@aiqa/ai-agents';
import { QUESTIONS } from '@aiqa/interview-learning';

const ROOT = path.resolve(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'docs', 'case-study.md');
export const START = '<!-- figures:start (pnpm case-study writes this part) -->';
export const END = '<!-- figures:end -->';

export interface Measured {
  measured: { what: string; result: string; model: string; when: string; source: string }[];
  pending: { what: string; run: string }[];
}

export interface Figures {
  packages: number;
  apps: number;
  specs: number;
  unitTestFiles: number;
  adrs: number;
  guides: number;
  questions: number;
  workflows: number;
  ciJobs: number;
  triage: { cases: number; decided: number; right: number };
}

/** The platform's size and the rules-only triage result, from the files at this commit. */
export function countFigures(files: readonly string[], ciYaml: string): Figures {
  const count = (re: RegExp) => files.filter((f) => re.test(f)).length;
  const jobs = ciYaml.slice(ciYaml.indexOf('\njobs:')).match(/^ {2}[a-z0-9-]+:\s*$/gm) ?? [];
  let decided = 0;
  let right = 0;
  for (const c of TRIAGE_CASES) {
    const verdict = triageByRules(c.input);
    if (!verdict) continue;
    decided++;
    if (verdict.label === c.expected) right++;
  }
  return {
    packages: count(/^packages\/[^/]+\/package\.json$/),
    apps: count(/^apps\/[^/]+\/package\.json$/),
    specs: count(/\.spec\.ts$/),
    unitTestFiles: count(/\.test\.ts$/),
    adrs: count(/^docs\/adr\/\d{4}-.+\.md$/),
    guides: count(/^docs\/learning\/\d{2}-.+\.md$/),
    questions: QUESTIONS.length,
    workflows: count(/^\.github\/workflows\/.+\.ya?ml$/),
    ciJobs: jobs.length,
    triage: { cases: TRIAGE_CASES.length, decided, right },
  };
}

const cell = (text: string) => text.replaceAll('|', '\\|');
/** A command in code style; words about where to look as they are. */
const runCell = (run: string) => (/^(pnpm|pwsh) /.test(run) ? '`' + cell(run) + '`' : cell(run));

/** The Markdown between the markers. */
export function render(f: Figures, m: Measured): string {
  const lines = [
    '### What the repository holds',
    '',
    'Counted from the files git tracks, each time the docs site is built.',
    '',
    '| Part | Count |',
    '| --- | --- |',
    `| Packages and apps in the monorepo | ${f.packages} packages, ${f.apps} apps |`,
    `| Playwright spec files | ${f.specs} |`,
    `| Unit test files (Vitest) | ${f.unitTestFiles} |`,
    `| Architecture decision records | ${f.adrs} |`,
    `| Learning guides and interview questions | ${f.guides} guides, ${f.questions} questions |`,
    `| GitHub Actions workflows, and jobs in CI | ${f.workflows} workflows, ${f.ciJobs} jobs in \`ci.yml\` |`,
    '',
    '### Rules first, the model only when they are unsure',
    '',
    `The Triage agent's rules, run with no model on its ${f.triage.cases} labelled failures, decided ` +
      `${f.triage.decided} and got ${f.triage.right} of those right. The other ` +
      `${f.triage.cases - f.triage.decided} go to the model.`,
    '',
    '### Measured on the laptop',
    '',
    'A local model on the laptop CPU through Ollama, or the stack in Docker and kind. Each row is ' +
      'copied from the section of `docs/STATUS.md` that writes the run up.',
    '',
    '| What | Result | Model | When |',
    '| --- | --- | --- | --- |',
    ...m.measured.map((r) => `| ${cell(r.what)} | ${cell(r.result)} | ${cell(r.model)} | ${cell(r.when)} |`),
    '',
    '### To be measured',
    '',
    'These need the laptop, and stay here until their run is written up in `docs/STATUS.md`.',
    '',
    '| What | Run |',
    '| --- | --- |',
    ...m.pending.map((r) => `| ${cell(r.what)} | ${runCell(r.run)} |`),
  ];
  return lines.join('\n');
}

/** The page with its figures replaced; throws if a marker is missing. */
export function withFigures(page: string, figures: string): string {
  const a = page.indexOf(START);
  const b = page.indexOf(END);
  if (a < 0 || b < a) throw new Error(`docs/case-study.md needs the lines ${START} and ${END}`);
  return `${page.slice(0, a + START.length)}\n\n${figures}\n\n${page.slice(b)}`;
}

function main(): void {
  const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
  const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const measured = JSON.parse(fs.readFileSync(path.join(__dirname, 'measured.json'), 'utf8')) as Measured;
  const page = fs.readFileSync(PAGE, 'utf8');
  let next = withFigures(page, render(countFigures(files, ci), measured));
  next = execFileSync('pnpm', ['exec', 'prettier', '--stdin-filepath', PAGE], {
    cwd: ROOT,
    input: next,
    encoding: 'utf8',
  });
  if (process.argv.includes('--check')) {
    if (next !== page) {
      console.error('docs/case-study.md is out of date: run pnpm case-study and commit the result.');
      process.exit(1);
    }
    console.log('docs/case-study.md: figures up to date.');
    return;
  }
  fs.writeFileSync(PAGE, next);
  console.log('docs/case-study.md: figures written.');
}

if (require.main === module) main();
