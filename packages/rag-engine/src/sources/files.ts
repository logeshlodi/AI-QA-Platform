// File sources: which folders of the repository may be indexed, and how each file is read.
//
// It is an allow-list on purpose. A new folder is not indexed until it is named here, so a secret
// dropped somewhere unexpected cannot end up in the index (and from there in a model's prompt).
import fs from 'node:fs';
import path from 'node:path';
import type { DocumentKind, SourceDocument, Trust } from '../types';
import { loadAsMarkdown, loadedFormatOf, MAX_LOADED_BYTES } from './loaders';

export interface FileSource {
  /** Source name on each document, usable as a search filter. */
  name: string;
  /** Folders (or single files) to start from, relative to the repository root. */
  roots: string[];
  /** Which repository-relative paths under the roots belong to this source. */
  match: RegExp;
  kind: DocumentKind;
  /** Default `trusted`: text written in this repository. */
  trust?: Trust;
}

/**
 * Never indexed, whatever a source's roots or pattern say. One pattern per reason, so each stays
 * simple to read and to check.
 */
const NEVER: readonly RegExp[] = [
  // Dependencies and generated output.
  /(^|\/)(node_modules|\.git|\.aiqa|\.next|dist|build|coverage|reports)(\/|$)/,
  /(^|\/)(test-results|playwright-report|allure-results|\.stryker-tmp|_to_delete)(\/|$)/,
  // The folder and file guide, which the docs build writes from the repository itself.
  /^docs\/learning\/repo-guide\//,
  // Secrets: environment files, private keys and certificates.
  /(^|\/)\.env(\.|$)/,
  /\.(pem|key|p12|pfx)$/,
  /(^|\/)(id_rsa|id_ed25519)/,
];

/** Plain code-point order: the same on every machine, unlike localeCompare. */
function byCodePoint(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** True when a repository-relative path may ever be indexed. */
export function isIndexable(relPath: string): boolean {
  const normalised = relPath.replaceAll('\\', '/');
  return !NEVER.some((pattern) => pattern.test(normalised));
}

/**
 * The sources indexed by default. ADRs and learning guides are named separately from the rest of
 * docs so a search can ask for "only decisions". The order matters: a file goes to the first source
 * that matches it.
 */
export const FILE_SOURCES: readonly FileSource[] = [
  {
    // Documents from outside the repository that a person wants the agents to know: a vendor's API
    // guide as a PDF, a team's test strategy in Word, a saved help page. The folder is git-ignored, so
    // a company document put here stays on that laptop. Other people wrote them, so they are
    // untrusted: quoted to a model as data, and left out by --trusted-only. Converted to Markdown by
    // the loaders (loaders.ts). The folder does not exist by default, so the default index is as
    // Phase 10 measured it.
    name: 'library',
    roots: ['docs/library'],
    match: /^docs\/library\/.*\.(md|pdf|docx|html?)$/i,
    kind: 'markdown',
    trust: 'untrusted',
  },
  { name: 'adr', roots: ['docs/adr'], match: /^docs\/adr\/\d{4}-.*\.md$/, kind: 'markdown' },
  {
    // The learning guides, but not Level 0 (docs/learning/level-0) or the courses (docs/learning/courses):
    // those are long chapters that teach people general skills, not knowledge about this repository. Indexed,
    // they mention many of the repository's files in passing and outrank the files themselves: the
    // golden set's recall@5 fell from 80 % to 72.5 % with them (monkey-test, no-screenplay and
    // order-states). The first Playwright course chapters did the same (order-states again). The
    // shorter learning-path guides beside them cover the same topics and stay indexed. All stay on the
    // docs site.
    name: 'learning',
    roots: ['docs/learning'],
    match: /^docs\/learning\/(?!level-0\/|courses\/).*\.md$/,
    kind: 'markdown',
  },
  {
    name: 'docs',
    roots: ['docs'],
    match: /^docs\/(?!learning\/(?:level-0|courses)\/).*\.md$/,
    kind: 'markdown',
  },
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
  return dayOf(fs.statSync(file).mtime);
}

function dayOf(time: Date): string {
  return time.toISOString().slice(0, 10);
}

/** A file a source allows that was not read, and why (too large, or a loader could not read it). */
export interface SkippedFile {
  path: string;
  reason: string;
}

/**
 * Reads the files as documents. Markdown, code and JSONL are read as text; PDFs, Word documents and
 * HTML pages go through a loader that turns them into Markdown. A file a loader cannot read (too
 * large, encrypted, broken) is skipped and reported through `onSkip`, so one bad PDF does not stop
 * the whole index.
 */
export async function readFileDocuments(
  root: string,
  sources: readonly FileSource[] = FILE_SOURCES,
  onSkip: (skipped: SkippedFile) => void = () => {},
): Promise<SourceDocument[]> {
  const docs: SourceDocument[] = [];
  for (const rel of listSourceFiles(root, sources)) {
    const source = sourceFor(rel, sources) as FileSource; // listSourceFiles kept only matching paths
    const file = path.join(root, rel);
    const base = { path: rel, source: source.name, kind: source.kind, trust: source.trust ?? 'trusted' };
    const format = loadedFormatOf(rel);
    if (!format) {
      docs.push({ ...base, text: fs.readFileSync(file, 'utf8'), date: fileDate(file) });
      continue;
    }
    // One open file for the size check and the read, so the file cannot change between the two.
    const fd = fs.openSync(file, 'r');
    let bytes: Buffer;
    let date: string;
    try {
      const stat = fs.fstatSync(fd);
      date = dayOf(stat.mtime);
      if (stat.size > MAX_LOADED_BYTES) {
        onSkip({ path: rel, reason: `${Math.round(stat.size / 1024 / 1024)} MB is over the 20 MB limit` });
        continue;
      }
      bytes = fs.readFileSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      const text = await loadAsMarkdown(format, bytes, path.basename(rel));
      if (text.trim()) docs.push({ ...base, kind: 'markdown', text, from: format, date });
      else onSkip({ path: rel, reason: 'no text in it (a scanned PDF needs OCR first)' });
    } catch (error) {
      onSkip({ path: rel, reason: `the ${format} loader could not read it: ${(error as Error).message}` });
    }
  }
  return docs;
}
