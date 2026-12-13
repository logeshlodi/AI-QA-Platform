// Lint for snapshot files (pnpm snapshots:check). A snapshot is only worth keeping while a reviewer
// can read it and a change to it is a decision, so CI fails on:
//
//   oversized    a snapshot file over 20 KB, or one entry of a .snap file over 150 lines: nobody
//                reviews that, so a regression inside it passes as "updated the snapshot";
//   unredacted   a UUID, an ISO timestamp or a JWT in a snapshot: values that change every run make
//                the snapshot fail for no reason, or tempt someone to update it without looking
//                (redact them first, as packages/shared/src/redact.ts does). A value written into
//                the source itself (an example id in an agent's prompt) is fixed, not run-time data;
//                it is allowed;
//   unreviewed   with --changed-since <ref> (pull requests), any snapshot file the branch changed,
//                unless the pull request carries the label snapshots-reviewed: a person says they
//                read the diff. Vitest and Playwright never write new snapshots in CI (CI mode),
//                so a missing one fails there instead.
//
// Prompt snapshots of the agents (packages/ai-agents/tests/__snapshots__/prompts) are text a person
// reads anyway; they are held to the same rules.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const LIMITS = { fileBytes: 20 * 1024, entryLines: 150 };

const DYNAMIC = [
  ['UUID', /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i],
  ['ISO timestamp', /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
];

/** A snapshot file: anything under a __snapshots__ folder (images aside), or a .snap file. */
export const isSnapshot = (file) =>
  (/(^|\/)__snapshots__\//.test(file) || file.endsWith('.snap')) && !/\.(png|jpe?g|webp)$/i.test(file);

/**
 * Problems with one snapshot file's content, each a full sentence naming the file. `isFixed(value)`
 * says a UUID, timestamp or token is written in the source, so it does not change between runs.
 */
export function problemsIn(file, text, isFixed = () => false) {
  const problems = [];
  const bytes = Buffer.byteLength(text);
  if (bytes > LIMITS.fileBytes)
    problems.push(
      `${file} is ${Math.round(bytes / 1024)} KB (limit ${LIMITS.fileBytes / 1024} KB): too large to review. Snapshot a smaller, chosen part of the output.`,
    );
  if (file.endsWith('.snap'))
    for (const [, name, body] of text.matchAll(/^exports\[`([^`]*)`\] = `([\s\S]*?)`;$/gm)) {
      const lines = body.split('\n').length;
      if (lines > LIMITS.entryLines)
        problems.push(
          `${file} › "${name}" is ${lines} lines (limit ${LIMITS.entryLines}): too long to review. Assert the parts that matter instead.`,
        );
    }
  for (const [kind, pattern] of DYNAMIC) {
    const global = new RegExp(pattern.source, `${pattern.flags}g`);
    const value = [...text.matchAll(global)].map((m) => m[0]).find((v) => !isFixed(v));
    if (value)
      problems.push(
        `${file} holds a ${kind} (${value.slice(0, 40)}): a value that changes every run. Redact it before the snapshot is taken.`,
      );
  }
  return problems;
}

/** Every snapshot file under the repository, as git sees it (tracked files only). */
function trackedSnapshots(root) {
  return execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && isSnapshot(f));
}

/** Snapshot files the branch changed since `ref`. */
export function changedSnapshots(root, ref) {
  return execFileSync('git', ['-C', root, 'diff', '--name-only', `${ref}...HEAD`], { encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && isSnapshot(f));
}

/** True when the value is written in a tracked file that is not a snapshot: fixed, not run-time data. */
function writtenInSource(root, value) {
  try {
    execFileSync(
      'git',
      ['-C', root, 'grep', '-q', '-F', value, '--', '.', ':(exclude)**/__snapshots__/**', ':(exclude)*.snap'],
      {
        stdio: 'ignore',
      },
    );
    return true;
  } catch {
    return false; // git grep exits 1 when nothing matches
  }
}

/** The file's text, or undefined when git still lists a file that is gone from the working tree. */
function readSnapshot(full) {
  // Read straight away rather than check first: a check and a later read can see different files.
  try {
    return readFileSync(full, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

function main(argv) {
  const root = process.cwd();
  const problems = [];
  for (const file of trackedSnapshots(root)) {
    const full = path.join(root, file);
    const text = readSnapshot(full);
    if (text === undefined) continue;
    problems.push(...problemsIn(file, text, (value) => writtenInSource(root, value)));
  }
  const at = argv.indexOf('--changed-since');
  if (at >= 0) {
    const ref = argv[at + 1];
    const reviewed = process.env.SNAPSHOTS_REVIEWED === 'true';
    const changed = changedSnapshots(root, ref);
    if (changed.length > 0 && !reviewed)
      problems.push(
        `${changed.length} snapshot file(s) changed on this branch (${changed.join(', ')}). Read the diff, then add the label snapshots-reviewed to the pull request.`,
      );
  }
  for (const p of problems) console.error(`snapshots: ${p}`);
  const count = trackedSnapshots(root).length;
  console.log(
    problems.length
      ? `snapshots: ${problems.length} problem(s)`
      : `snapshots: ${count} files checked, all fine.`,
  );
  return problems.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
