// File sources: which folders of the repository may be indexed, and how each file is read.
//
// It is an allow-list on purpose. A new folder is not indexed until it is named here, so a secret
// dropped somewhere unexpected cannot end up in the index (and from there in a model's prompt).
import fs from 'node:fs';
import path from 'node:path';
import type { DocumentKind, SourceDocument } from '../types';

export interface FileSource {
  /** Source name on each document, usable as a search filter. */
  name: string;
  /** Folders (or single files) to start from, relative to the repository root. */
  roots: string[];
  /** Which repository-relative paths under the roots belong to this source. */
  match: RegExp;
  kind: DocumentKind;
}

/** Never indexed, whatever a source's roots or pattern say: secrets, dependencies, generated output. */
const NEVER =
  /(^|\/)(node_modules|\.git|\.aiqa|\.next|dist|build|coverage|reports|test-results|playwright-report|allure-results|\.stryker-tmp|_to_delete)(\/|$)|(^|\/)\.env(\.|$)|\.(pem|key|p12|pfx)$|(^|\/)(id_rsa|id_ed25519)/;

/** Plain code-point order: the same on every machine, unlike localeCompare. */
function byCodePoint(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** True when a repository-relative path may ever be indexed. */
export function isIndexable(relPath: string): boolean {
  return !NEVER.test(relPath.replaceAll('\\', '/'));
}

/**
 * The sources indexed by default. ADRs and learning guides are named separately from the rest of
 * docs so a search can ask for "only decisions". The order matters: a file goes to the first source
 * that matches it.
 */
export const FILE_SOURCES: readonly FileSource[] = [
  { name: 'adr', roots: ['docs/adr'], match: /^docs\/adr\/\d{4}-.*\.md$/, kind: 'markdown' },
  { name: 'learning', roots: ['docs/learning'], match: /^docs\/learning\/.*\.md$/, kind: 'markdown' },
  { name: 'docs', roots: ['docs'], match: /^docs\/.*\.md$/, kind: 'markdown' },
  { name: 'ai-kit', roots: ['ai-kit'], match: /^ai-kit\/.*\.md$/, kind: 'markdown' },
  {
    name: 'readme',
    roots: ['README.md', 'CONTRIBUTING.md', 'packages', 'apps'],
    match: /^(README|CONTRIBUTING)\.md$|^(packages|apps)\/[^/]+\/README\.md$/,
    kind: 'markdown',
  },
  {
    name: 'domain',
    roots: ['memories/repo/domain'],
    match: /^memories\/repo\/domain\/[^/]+\.jsonl$/,
    kind: 'jsonl',
  },
  {
    // The repo's own test code, so generated tests can copy its style: page objects, components,
    // flows, screens, fixtures and specs. Not the engines' sources: those answer "how is it built",
    // which the docs and ADRs explain better.
    name: 'code',
    roots: ['packages', 'apps'],
    match:
      /^(packages|apps)\/[^/]+\/(src\/(pages|components|flows|screens|fixtures)\/.*\.ts|(tests|specs)\/.*\.spec\.ts)$/,
    kind: 'typescript',
  },
];

/** Which source a path belongs to, or undefined when no source allows it. */
export function sourceFor(
  relPath: string,
  sources: readonly FileSource[] = FILE_SOURCES,
): FileSource | undefined {
  if (!isIndexable(relPath)) return undefined;
  return sources.find((s) => s.match.test(relPath));
}

/** Every indexable file path under the sources' roots, repository-relative with `/`, sorted. */
export function listSourceFiles(root: string, sources: readonly FileSource[] = FILE_SOURCES): string[] {
  const found = new Set<string>();
  const walk = (rel: string): void => {
    if (!isIndexable(rel)) return;
    const stat = fs.statSync(path.join(root, rel), { throwIfNoEntry: false });
    if (!stat) return; // A root missing from this checkout is simply not indexed.
    if (stat.isFile()) {
      if (sourceFor(rel, sources)) found.add(rel);
      return;
    }
    for (const entry of fs.readdirSync(path.join(root, rel))) walk(`${rel}/${entry}`);
  };
  for (const source of sources) for (const start of source.roots) walk(start);
  return [...found].sort(byCodePoint);
}

/**
 * The day a file last changed on this disk (its modification time, in UTC), for a date filter. A
 * fresh clone gives every file the clone's date; git history would be truer but needs git and a
 * full history, and the filter's main use is records, which carry their own dates.
 */
export function fileDate(file: string): string {
  return fs.statSync(file).mtime.toISOString().slice(0, 10);
}

/** Reads the files as documents. Docs and code in the repository are trusted text. */
export function readFileDocuments(
  root: string,
  sources: readonly FileSource[] = FILE_SOURCES,
): SourceDocument[] {
  return listSourceFiles(root, sources).map((rel) => {
    const source = sourceFor(rel, sources) as FileSource; // listSourceFiles kept only matching paths
    const file = path.join(root, rel);
    return {
      path: rel,
      source: source.name,
      kind: source.kind,
      text: fs.readFileSync(file, 'utf8'),
      trust: 'trusted',
      date: fileDate(file),
    };
  });
}
