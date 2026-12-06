#!/usr/bin/env node
// Release notes for a tag, from the root CHANGELOG.md: node scripts/release/notes.mjs v1.0.0 > notes.md
// Fails when the tag does not match package.json's version or the CHANGELOG has no section for it,
// so a release is never published without its notes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sectionOf } from './changelog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tag = process.argv[2] ?? '';
const version = tag.replace(/^v/, '');
const pkgVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (version !== pkgVersion) {
  console.error(`release notes: tag ${tag} does not match package.json version ${pkgVersion}`);
  process.exit(1);
}
const section = sectionOf(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), version);
if (!section) {
  console.error(`release notes: CHANGELOG.md has no section for ${version}. Run pnpm release:version.`);
  process.exit(1);
}
console.log(section);
console.log(
  `\n---\nFeatures are marked stable or experimental in [docs/features.md](https://github.com/logeshlodi/AI-QA-Platform/blob/${tag}/docs/features.md). The CycloneDX SBOM of this release is attached below.`,
);
