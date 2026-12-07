#!/usr/bin/env node
// pnpm release:version: turns the pending changesets into the next platform version.
//   1. reads the changesets (their summaries become the release notes)
//   2. `changeset version`: every @aiqa/* package to the new version (one fixed group), with its
//      own CHANGELOG.md, and the changesets removed
//   3. the root package.json to the same version, and a section at the top of the root CHANGELOG.md
// Then: review, commit, tag vX.Y.Z and push the tag (docs/releasing.md).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { changelogSection, prependSection, readChangesets } from './changelog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const changesets = readChangesets(root);
if (!changesets.length) {
  console.error('release:version: no changesets to release. Add one with pnpm changeset.');
  process.exit(1);
}

// Node runs the Changesets entry point directly: no shell, so it works in a path with spaces.
const bin = path.join(root, 'node_modules', '@changesets', 'cli', 'bin.js');
const run = spawnSync(process.execPath, [bin, 'version'], { cwd: root, stdio: 'inherit' });
if (run.status !== 0) process.exit(run.status ?? 1);

const version = JSON.parse(
  fs.readFileSync(path.join(root, 'packages', 'shared', 'package.json'), 'utf8'),
).version;
const pkgFile = path.join(root, 'package.json');
const pkg = fs.readFileSync(pkgFile, 'utf8');
fs.writeFileSync(pkgFile, pkg.replace(/"version": "[^"]+"/, `"version": "${version}"`));

const changelogFile = path.join(root, 'CHANGELOG.md');
let existing = '# Changelog\n';
try {
  existing = fs.readFileSync(changelogFile, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error; // the first release starts the changelog
}
const date = new Date().toISOString().slice(0, 10);
fs.writeFileSync(changelogFile, prependSection(existing, changelogSection(version, date, changesets)));

console.log(`\nrelease:version: ${version}. Review the changes, then:`);
console.log(`  git add -A && git commit -m "chore(release): v${version}"`);
console.log(`  git tag v${version} && git push && git push origin v${version}`);
