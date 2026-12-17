// Turns a document into chunks with ids and hashes, choosing the chunker by the document's kind.
import { contentHash } from '../hash';
import type { Chunk, SourceDocument } from '../types';
import { chunkMarkdown, type TextChunk } from './markdown';
import { chunkTypeScript } from './typescript';

/** One chunk per JSONL record: a record is already one fact. Lines that are not JSON are skipped. */
export function chunkJsonl(text: string): TextChunk[] {
  const chunks: TextChunk[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      return; // A broken line in a memory file is the scanner's problem; it is not indexed.
    }
    const fields = (record ?? {}) as { name?: unknown; id?: unknown };
    const heading = typeof fields.name === 'string' ? fields.name : String(fields.id ?? '');
    chunks.push({ heading, text: line, line: index + 1 });
  });
  return chunks;
}

/** Chunks a document. Ids are `<path>#<n>`; a hash covers what the embedder sees: path, heading, text. */
export function chunkDocument(doc: SourceDocument, maxChars = 1500): Chunk[] {
  let parts: TextChunk[];
  switch (doc.kind) {
    case 'markdown':
      parts = chunkMarkdown(doc.text, maxChars);
      break;
    case 'typescript':
      parts = chunkTypeScript(doc.text, doc.path, maxChars);
      break;
    case 'jsonl':
      parts = chunkJsonl(doc.text);
      break;
    case 'record':
      parts = doc.text.trim() ? [{ heading: '', text: doc.text.trim(), line: 0 }] : [];
      break;
  }
  return parts.map((part, index) => ({
    id: `${doc.path}#${index}`,
    path: doc.path,
    source: doc.source,
    heading: part.heading,
    text: part.text,
    hash: contentHash(doc.path, part.heading, part.text),
    trust: doc.trust,
    ...(part.line > 0 && !doc.from ? { line: part.line } : {}),
    kind: doc.kind,
    ...(doc.date ? { date: doc.date } : {}),
  }));
}

/**
 * The text an embedding model sees for a chunk: where it is from, its heading, then its body. The
 * path and heading carry meaning the body alone may not ("ADR 0006 > Decision").
 */
export function embeddingText(chunk: Pick<Chunk, 'path' | 'heading' | 'text'>): string {
  return `${chunk.path}\n${chunk.heading}\n\n${chunk.text}`;
}
