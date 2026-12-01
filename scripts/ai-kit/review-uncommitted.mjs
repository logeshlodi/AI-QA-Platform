#!/usr/bin/env node
// Reviews the work you have not committed yet, before you commit it. Writes, under review-output/<time>/:
//   changes.txt        git status: what changed, including new files (with --staged: the staged files)
//   diff.patch         the full diff against HEAD, new files included (with --staged: git diff --cached)
//   review.md          the rule-based review of changed specs and page objects (aiqa agents review)
//   for-assistant.md   a short brief to paste into (or point) Copilot, Claude Code or Codex at, so it
//                      reviews the same diff with the review skills
//
//   node scripts/ai-kit/review-uncommitted.mjs [--staged] [--model]
//     --staged  only what `git add` has staged, as staged: exactly what the next commit would record
//     --model   let the review ask the configured model too
// Exit code 1 when the review found a must-fix, like `aiqa agents review`.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const staged = process.argv.includes('--staged');
const status = staged
  ? git('diff', '--cached', '--name-status', '--diff-filter=ACMRD')
  : git('status', '--porcelain=v1', '--untracked-files=all');
if (status.status !== 0) {
  console.error(`review: git failed: ${status.stderr.trim() || 'is this a git repository?'}`);
  process.exit(2);
}
const ignored = /^(review-output|\.aiqa)\//;
const changes = status.stdout
  .split('\n')
  .filter(Boolean)
  .map((l) =>
    staged
      ? { code: `${l[0]} `, file: l.split('\t').pop() }
      : { code: l.slice(0, 2), file: l.slice(3).replace(/^"|"$/g, '').split(' -> ').pop() },
  )
  .filter((c) => !ignored.test(c.file));
if (!changes.length) {
  console.log(
    staged ? 'review: nothing staged to review (git add first).' : 'review: nothing uncommitted to review.',
  );
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = path.join(ROOT, 'review-output', stamp);
fs.mkdirSync(out, { recursive: true });
const relOut = path.relative(ROOT, out).replaceAll('\\', '/');

fs.writeFileSync(path.join(out, 'changes.txt'), `${changes.map((c) => `${c.code} ${c.file}`).join('\n')}\n`);
// New files are not in `git diff HEAD`; --intent-to-add would change the index, so diff them against nothing.
let diff = staged
  ? git('diff', '--cached', '--', '.', ':(exclude)review-output').stdout
  : git('diff', 'HEAD', '--', '.', ':(exclude)review-output').stdout;
if (!staged)
  for (const c of changes.filter((c) => c.code === '??'))
    diff += git(
      'diff',
      '--no-index',
      '--',
      process.platform === 'win32' ? 'NUL' : '/dev/null',
      c.file,
    ).stdout;
fs.writeFileSync(path.join(out, 'diff.patch'), diff);

// Node runs tsx's own entry point: no shell, so a checkout in a folder with spaces works on Windows.
const tsx = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const args = [
  tsx,
  'packages/cli/src/bin.ts',
  'agents',
  'review',
  ...(staged ? ['--staged'] : ['--base', 'HEAD']),
  '--markdown',
  `${relOut}/review.md`,
];
if (!process.argv.includes('--model')) args.push('--no-model');
const review = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
process.stdout.write(review.stdout ?? '');
process.stderr.write(review.stderr ?? '');
if (!fs.existsSync(path.join(out, 'review.md')))
  fs.writeFileSync(
    path.join(out, 'review.md'),
    `# Review\n\n${(review.stdout ?? '').trim() || 'No changed specs or page objects to review.'}\n`,
  );

fs.writeFileSync(
  path.join(out, 'for-assistant.md'),
  `# Review request

Review my ${staged ? 'staged changes (what the next commit records; review diff.patch, not the working tree)' : 'uncommitted changes'} in this repository. Use the review skills (\`playwright-spec-review\`,
\`diff-hygiene-review\`, \`naming-review\`, \`design-review\`, \`api-contract-review\` where they apply) on the
changed lines only, then combine them with \`merged-review-report\`. Do not edit files.

- Changed files (${changes.length}): \`${relOut}/changes.txt\`
- The diff: \`${relOut}/diff.patch\`
- The rule-based review already done (include its findings, do not repeat them as new): \`${relOut}/review.md\`

Every finding needs file:line, the rule, the consequence and the fix, as in CODE_REVIEW_GUIDE.md.
`,
);

console.log(
  `\nreview: ${changes.length} ${staged ? 'staged' : 'changed'} file(s). Written to ${relOut}/ (changes.txt, diff.patch, review.md, for-assistant.md).`,
);
console.log(`Next: ask your assistant to "follow ${relOut}/for-assistant.md", or run /review-code.`);
process.exit(review.status ?? 0);
