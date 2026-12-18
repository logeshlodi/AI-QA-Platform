// Knowledge from the trackers (Phase 12, I2): Jira issues, Confluence pages and the repository's
// GitHub Wiki. `aiqa rag sync` fetches them into `.aiqa/knowledge/<source>/` (git-ignored) with
// @aiqa/integrations; this file only reads that folder, so `rag index` stays offline and this package
// does not depend on the integrations one.
//
// Each source is off until it is named (RAG_SOURCES), so the default index is the one Phase 10 and
// A5 measured. Other people wrote all of it, so every document is untrusted: quoted to a model as
// data, and left out by --trusted-only.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { SourceDocument } from '../types';
import { htmlToMarkdown, MAX_LOADED_BYTES } from './loaders';
import type { SkippedFile } from './files';

export const KNOWLEDGE_SOURCE_NAMES = ['jira', 'confluence', 'wiki'] as const;
export type KnowledgeSourceName = (typeof KNOWLEDGE_SOURCE_NAMES)[number];

/** The names in a comma list (RAG_SOURCES); an unknown name is an error that lists the known ones. */
export function knowledgeSourcesFrom(list: string | undefined): KnowledgeSourceName[] {
  const names = (list ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const unknown = names.filter((n) => !(KNOWLEDGE_SOURCE_NAMES as readonly string[]).includes(n));
  if (unknown.length)
    throw new Error(
      `Unknown knowledge source ${unknown.join(', ')}: choose from ${KNOWLEDGE_SOURCE_NAMES.join(', ')}.`,
    );
  return [...new Set(names)] as KnowledgeSourceName[];
}

// The item shape @aiqa/integrations writes (knowledge.ts there); checked again here, since the
// folder is only files on a disk.
const itemSchema = z.object({
  source: z.enum(['jira', 'confluence']),
  id: z.string().min(1),
  title: z.string(),
  url: z.string(),
  updated: z.string(),
  format: z.enum(['markdown', 'html']),
  body: z.string(),
});

const DAY = /^\d{4}-\d{2}-\d{2}/;

function itemDocuments(dir: string, source: 'jira' | 'confluence', onSkip: (s: SkippedFile) => void) {
  const folder = path.join(dir, source);
  if (!fs.existsSync(folder)) return [];
  const docs: SourceDocument[] = [];
  const names = fs
    .readdirSync(folder)
    .filter((n) => n.endsWith('.json') && !n.startsWith('.'))
    .sort((a, b) => a.localeCompare(b, 'en'));
  for (const name of names) {
    const where = `${source}/${name}`;
    let item: z.infer<typeof itemSchema>;
    try {
      item = itemSchema.parse(JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')));
    } catch {
      onSkip({ path: where, reason: 'not a knowledge item (run aiqa rag sync again)' });
      continue;
    }
    const body = item.format === 'html' ? htmlToMarkdown(item.body) : item.body;
    docs.push({
      path: `${source}:${item.id}`,
      source,
      kind: 'markdown',
      trust: 'untrusted',
      text: [`# ${item.title}`, `Source: ${item.url}`, body].filter((p) => p.trim()).join('\n\n'),
      ...(DAY.test(item.updated) ? { date: item.updated.slice(0, 10) } : {}),
    });
  }
  return docs;
}

/** One page, size and date read from the same open file, so they describe what was read. */
function readPage(file: string): { text: string; date: string } | undefined {
  const fd = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (stat.size > MAX_LOADED_BYTES) return undefined;
    return { text: fs.readFileSync(fd, 'utf8'), date: stat.mtime.toISOString().slice(0, 10) };
  } finally {
    fs.closeSync(fd);
  }
}

/** The wiki clone's Markdown pages; `.git` and anything over the loaders' size limit are left out. */
function wikiDocuments(dir: string, onSkip: (s: SkippedFile) => void): SourceDocument[] {
  const root = path.join(dir, 'wiki');
  if (!fs.existsSync(root)) return [];
  const docs: SourceDocument[] = [];
  const walk = (rel: string): void => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue; // .git, and hidden files
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile() && /\.(md|markdown)$/i.test(entry.name)) {
        const page = readPage(path.join(root, child));
        if (!page) {
          onSkip({ path: `wiki/${child}`, reason: 'over the 20 MB limit' });
          continue;
        }
        docs.push({
          path: `wiki:${child}`,
          source: 'wiki',
          kind: 'markdown',
          trust: 'untrusted',
          text: page.text,
          date: page.date,
        });
      }
    }
  };
  walk('');
  return docs.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** The documents of the named sources from the sync folder. A source never synced has none. */
export function readKnowledgeDocuments(
  dir: string,
  sources: readonly KnowledgeSourceName[],
  onSkip: (skipped: SkippedFile) => void = () => {},
): SourceDocument[] {
  const docs: SourceDocument[] = [];
  for (const source of sources) {
    if (source === 'wiki') docs.push(...wikiDocuments(dir, onSkip));
    else docs.push(...itemDocuments(dir, source, onSkip));
  }
  return docs;
}
