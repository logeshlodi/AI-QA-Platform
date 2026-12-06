// The root CHANGELOG.md: one section per platform version, made from the changesets it releases.
// Used by version.mjs (writes the section) and notes.mjs (reads it back for the GitHub release).
import fs from 'node:fs';
import path from 'node:path';

const BUMPS = ['major', 'minor', 'patch'];
const HEADINGS = { major: 'Breaking changes', minor: 'Features', patch: 'Fixes' };

/** One changeset file: its bump (the largest it asks for any package) and its summary. */
export function parseChangeset(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error('a changeset needs front matter (--- … ---) and a summary');
  const bumps = [...m[1].matchAll(/:\s*['"]?(major|minor|patch)['"]?\s*$/gm)].map((b) => b[1]);
  if (!bumps.length) throw new Error('a changeset names at least one package and its bump');
  const bump = BUMPS.find((b) => bumps.includes(b));
  return { bump, summary: m[2].trim() };
}

/** The pending changesets in .changeset/ (README.md and config.json are not changesets). */
export function readChangesets(root) {
  const dir = path.join(root, '.changeset');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .sort()
    .map((f) => parseChangeset(fs.readFileSync(path.join(dir, f), 'utf8')));
}

/** A CHANGELOG section: the version, the date, and the summaries grouped by bump, biggest first. */
export function changelogSection(version, date, changesets) {
  const lines = [`## ${version} (${date})`, ''];
  for (const bump of BUMPS) {
    const items = changesets.filter((c) => c.bump === bump);
    if (!items.length) continue;
    lines.push(`### ${HEADINGS[bump]}`, '');
    for (const c of items) {
      const [first, ...rest] = c.summary.split('\n');
      lines.push(`- ${first}`, ...rest.map((l) => (l ? `  ${l}` : '')));
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** Adds a section under the title, newest first. */
export function prependSection(changelog, section) {
  const title = '# Changelog\n';
  const body = changelog.startsWith(title) ? changelog.slice(title.length).replace(/^\n+/, '') : changelog;
  return `${title}\n${section.trimEnd()}\n\n${body}`.trimEnd() + '\n';
}

/** The section of one version, without its heading, for the release notes. */
export function sectionOf(changelog, version) {
  const start = changelog.indexOf(`\n## ${version} `);
  if (start === -1) return undefined;
  const rest = changelog.slice(start + 1);
  const next = rest.indexOf('\n## ', 1);
  return (next === -1 ? rest : rest.slice(0, next)).split('\n').slice(1).join('\n').trim();
}
