// Jira requirements memory (Phase 12, I2; the roadmap's Part 17): `aiqa jira pull` writes a sprint's
// or an epic's stories to memories/requirements/<key>.json with their acceptance criteria parsed by
// the A0 story parser, and the pre-commit check compares the staged change with them.
//
// The check follows the requirements-checker skill's steps with rules only, no model: pick each
// criterion's domain words, find them in the change (the criterion is touched), then look for a test
// that holds them (the criterion is tested). It warns; it never blocks a commit.
//
// The memory holds a team's stories, so the folder is git-ignored: it stays on the machine that
// pulled it.
import { parseStory } from '@aiqa/ai-agents';
import {
  allowedHosts,
  integrationSettings,
  issueKeySchema,
  JiraTracker,
  type Story,
} from '@aiqa/integrations';
import { ConfigError, type Env } from '@aiqa/shared';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { injectionWarning, storyFile } from './story-source';

export const REQUIREMENTS_DIR = path.join('memories', 'requirements');
/** Its presence turns the pre-commit check on for this clone (`aiqa jira hook install`). */
export const HOOK_MARKER = path.join('.aiqa', 'jira-hook');

export const requirementRecordSchema = z.object({
  story: z.object({ id: z.string(), title: z.string(), url: z.string(), status: z.string() }),
  source: z.literal('jira'),
  pulledAt: z.string(),
  criteria: z.array(z.object({ id: z.string(), text: z.string() })),
});
export type RequirementRecord = z.infer<typeof requirementRecordSchema>;

/** The JQL for a sprint (a number) or an epic (a key); both are checked, so no text reaches JQL. */
export function pullQuery(target: { sprint?: string; epic?: string }): string {
  if (Boolean(target.sprint) === Boolean(target.epic))
    throw new ConfigError('Give one of --sprint <id> (a number) or --epic <key> (SHOP-1).');
  const stories = 'issuetype not in subTaskIssueTypes() ORDER BY rank';
  if (target.sprint) {
    if (!/^\d+$/.test(target.sprint))
      throw new ConfigError(`--sprint takes the sprint's number (12), not ${target.sprint}.`);
    return `sprint = ${target.sprint} AND ${stories}`;
  }
  const epic = issueKeySchema.safeParse(target.epic);
  if (!epic.success || !/^[A-Z]/.test(epic.data))
    throw new ConfigError(`--epic takes an issue key (SHOP-1), not ${target.epic}.`);
  return `parent = ${epic.data} AND ${stories}`;
}

/** A story as the memory keeps it: the parser's numbered conditions, as their text. */
export function requirementRecord(story: Story, now: Date): RequirementRecord {
  const conditions = parseStory(storyFile(story).text).conditions;
  return {
    story: { id: story.key, title: story.title, url: story.url, status: story.status },
    source: 'jira',
    pulledAt: now.toISOString(),
    criteria: conditions.map((c) => ({ id: c.id, text: c.text })),
  };
}

/** Writes one story's file. The key comes from Jira's answer, so it must be a plain issue key. */
export function writeRecord(root: string, record: RequirementRecord): string {
  const key = issueKeySchema.safeParse(record.story.id);
  if (!key.success || key.data !== record.story.id)
    throw new ConfigError(
      `Jira returned a story key that is not an issue key: ${JSON.stringify(record.story.id)}`,
    );
  const relative = path.join(REQUIREMENTS_DIR, `${key.data}.json`);
  fs.mkdirSync(path.join(root, REQUIREMENTS_DIR), { recursive: true });
  fs.writeFileSync(path.join(root, relative), `${JSON.stringify(record, null, 2)}\n`);
  return relative;
}

export function readRecords(root: string): RequirementRecord[] {
  const dir = path.join(root, REQUIREMENTS_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b, 'en'))
    .flatMap((n) => {
      const parsed = requirementRecordSchema.safeParse(
        JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) as unknown,
      );
      return parsed.success ? [parsed.data] : [];
    });
}

/** Empties the memory, or removes one story; says how many files went. */
export function clearRecords(root: string, key?: string): number {
  const dir = path.join(root, REQUIREMENTS_DIR);
  if (!fs.existsSync(dir)) return 0;
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.json') && (!key || n === `${key}.json`));
  for (const n of names) fs.rmSync(path.join(dir, n));
  return names.length;
}

export interface PullDeps {
  /** Injected in tests: the replay server stands in for Jira. */
  fetch?: typeof fetch;
  now?: () => Date;
}

/** Reads the sprint's or epic's stories from Jira (reads only) and writes one memory file each. */
export async function pullRequirements(
  target: { sprint?: string; epic?: string },
  env: Env,
  root: string,
  deps: PullDeps = {},
): Promise<string> {
  const jql = pullQuery(target);
  const settings = integrationSettings(env);
  if (!settings.jira)
    throw new ConfigError(
      'jira is not set up: set JIRA_BASE_URL and JIRA_EMAIL in .env, and JIRA_API_TOKEN or run aiqa jira login.',
    );
  const jira = new JiraTracker(settings.jira, {
    allowedHosts: allowedHosts(settings),
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });
  const now = (deps.now ?? (() => new Date()))();
  const stories: Story[] = [];
  for (const key of await jira.searchKeys(jql)) stories.push(await jira.readStory(key));
  const files = stories.map((story) => writeRecord(root, requirementRecord(story, now)));
  return formatPull(files, pullWarnings(stories));
}

/** What a pull did, for the command line. */
export function formatPull(files: string[], warnings: string[]): string {
  if (!files.length) return 'No stories matched; the memory is unchanged.';
  return [
    `Pulled ${files.length} ${files.length === 1 ? 'story' : 'stories'} into ${REQUIREMENTS_DIR}:`,
    ...files.map((f) => `  ${f}`),
    ...warnings,
  ].join('\n');
}

// --------------------------------------------------------------------------------------- the check

// Words that say how a criterion is written, not what it is about.
const STOP = new Set(
  (
    'about above after again also always back been before being below between both cannot could does done ' +
    'each every from given have into just least less like make many more most must need never only other ' +
    'over same scenario see shall should show shows some such than that their them then there these they ' +
    'this those under until upon used user users using very want when where which while will with without ' +
    'would your page click clicks button'
  ).split(' '),
);

/** A criterion's domain words: four letters or more, not a step word, singular. */
export function keywords(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? [];
  const stems = words.filter((w) => !STOP.has(w)).map((w) => (w.length > 4 ? w.replace(/s$/, '') : w));
  return [...new Set(stems)];
}

/** How many of the words a text holds, as whole-word starts ("item" matches "items"). */
function hits(words: readonly string[], text: string): number {
  const lower = text.toLowerCase();
  return words.filter((w) => new RegExp(`\\b${w}`).test(lower)).length;
}

/** Two of a criterion's words must appear (one, when it has only one), so a lone "cart" is not enough. */
const enough = (words: readonly string[]) => Math.min(2, words.length);

export interface StagedFile {
  file: string;
  /** The lines the change adds. */
  added: string;
}

export interface SourceFile {
  file: string;
  text: string;
}

export interface CriterionFinding {
  story: string;
  id: string;
  text: string;
  /** The changed files that hold the criterion's words. */
  touchedBy: string[];
  /** Test files that hold them, staged or already in the repository. */
  tests: string[];
}

export const TEST_FILE = /\.(spec|test)\.[cm]?[jt]sx?$/;

/** The criteria the staged change touches, each with the tests that cover its words. */
export function checkStaged(
  records: readonly RequirementRecord[],
  staged: readonly StagedFile[],
  testFiles: readonly SourceFile[],
): CriterionFinding[] {
  const findings: CriterionFinding[] = [];
  for (const record of records) {
    for (const criterion of record.criteria) {
      const words = keywords(criterion.text);
      if (!words.length) continue;
      const touchedBy = staged.filter((s) => hits(words, s.added) >= enough(words)).map((s) => s.file);
      if (!touchedBy.length) continue;
      const tests = testFiles.filter((t) => hits(words, t.text) >= enough(words)).map((t) => t.file);
      findings.push({ story: record.story.id, id: criterion.id, text: criterion.text, touchedBy, tests });
    }
  }
  return findings;
}

const clip = (text: string, n = 90) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

/** The hook's report: nothing when the change touches no pulled criterion. */
export function formatCheck(findings: readonly CriterionFinding[]): string {
  if (!findings.length) return '';
  const untested = findings.filter((f) => !f.tests.length);
  const lines = [
    `Jira requirements: this change touches ${findings.length} acceptance ${findings.length === 1 ? 'criterion' : 'criteria'}` +
      (untested.length ? `, ${untested.length} with no test found.` : ', each with a test.'),
  ];
  for (const f of findings) {
    const where = f.tests.length ? `tested in ${f.tests.slice(0, 2).join(', ')}` : 'no test found';
    lines.push(`  ${f.story} ${f.id} ${clip(f.text)}`, `    changed in ${f.touchedBy.join(', ')}; ${where}`);
  }
  lines.push('This is a warning only; the commit goes ahead.');
  return lines.join('\n');
}

/** The added lines of each file in `git diff --cached --unified=0` output. */
export function stagedFromDiff(diff: string): StagedFile[] {
  const out = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const file = line.slice(4).replace(/^b\//, '');
      current = file === '/dev/null' ? undefined : [];
      if (current) out.set(file, current);
    } else if (current && line.startsWith('+')) current.push(line.slice(1));
  }
  return [...out].map(([file, added]) => ({ file, added: added.join('\n') }));
}

/** Warnings for stories whose text looks like instructions (they are kept as data either way). */
export function pullWarnings(stories: readonly Story[]): string[] {
  return stories.flatMap((s) => {
    const w = injectionWarning(`jira story ${s.key}`, [s.title, s.description, ...s.acceptanceCriteria]);
    return w ? [w] : [];
  });
}

/** The most test files the check reads, and the largest it reads whole. */
const MAX_TEST_FILES = 3000;
const MAX_TEST_BYTES = 512 * 1024;

/** A file's text, or undefined when it is gone or too big; size and text come from one open file. */
function readSmall(file: string): string | undefined {
  let fd: number;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return undefined; // deleted in the working tree but still tracked
  }
  try {
    return fs.fstatSync(fd).size > MAX_TEST_BYTES ? undefined : fs.readFileSync(fd, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function git(root: string, args: string[]): string {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${(run.stderr || '').trim()}`);
  return run.stdout;
}

/** The hook's check: the staged change against the pulled stories. Empty when nothing applies. */
export function checkRepository(root: string): string {
  const records = readRecords(root);
  if (!records.length) return '';
  const staged = stagedFromDiff(
    git(root, ['diff', '--cached', '--unified=0', '--no-color', '--no-ext-diff', '--diff-filter=ACMR']),
  );
  if (!staged.length) return '';
  const tests: SourceFile[] = [];
  for (const file of git(root, ['ls-files', '-z'])
    .split('\0')
    .filter((f) => TEST_FILE.test(f))) {
    if (tests.length >= MAX_TEST_FILES) break;
    const text = readSmall(path.join(root, file));
    if (text !== undefined) tests.push({ file, text });
  }
  // A test staged in this commit counts too, as do its added lines.
  for (const s of staged)
    if (TEST_FILE.test(s.file) && !tests.some((t) => t.file === s.file))
      tests.push({ file: s.file, text: s.added });
  return formatCheck(checkStaged(records, staged, tests));
}

/** Turns the pre-commit check on or off for this clone; says what it did. */
export function setHook(root: string, on: boolean): string {
  const marker = path.join(root, HOOK_MARKER);
  if (on) {
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, 'The pre-commit hook runs `aiqa jira check --staged` while this file exists.\n');
    return `The pre-commit check is on for this clone (${HOOK_MARKER}). It warns and never blocks a commit.`;
  }
  fs.rmSync(marker, { force: true });
  return 'The pre-commit check is off for this clone.';
}
