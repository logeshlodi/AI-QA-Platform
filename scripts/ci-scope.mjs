#!/usr/bin/env node
// Says whether a change needs the whole CI run. A change to documentation pages alone cannot break a
// suite, so CI then runs the quality job and the docs build and skips the rest (a few minutes instead of
// a quarter of an hour). Anything else, or any doubt, runs everything; the nightly run always does.
//
//   node scripts/ci-scope.mjs          prints code=true or code=false for the last commit (a merge
//                                      commit on a pull request), and writes it to $GITHUB_OUTPUT
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Pages people read. Not every Markdown file: docs/samples and docs/examples feed tests, prompts are
 * Markdown too, and packages/templates copies its README files into new projects.
 */
const PAGES = [
  /^docs\/(?!samples\/|examples\/).+\.md$/,
  /^[^/]+\.md$/,
  /^\.changeset\/.+\.md$/,
  /^(apps|packages|infrastructure)\/[^/]+\/README\.md$/,
];

/** True when any file is more than a documentation page, or when no file is known. */
export function needsFullRun(files) {
  return files.length === 0 || files.some((file) => !PAGES.some((page) => page.test(file)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const event = process.env.GITHUB_EVENT_NAME ?? '';
  let code = true;
  if (event === 'push' || event === 'pull_request') {
    // --no-renames: a file moved out of a package counts with its old path too.
    const diff = spawnSync('git', ['diff', '--name-only', '--no-renames', 'HEAD^1', 'HEAD'], {
      encoding: 'utf8',
    });
    code = diff.status !== 0 || needsFullRun(diff.stdout.split('\n').filter(Boolean));
  }
  console.log(`code=${code}${code ? '' : ' (documentation pages only: the suites are skipped)'}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `code=${code}\n`);
}
