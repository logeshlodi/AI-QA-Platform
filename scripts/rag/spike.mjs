#!/usr/bin/env node
// `pnpm rag:spike`: the Phase 10 R0 spike. Before any RAG code is written for real, it answers four
// questions on this laptop, with this repository, so the choices in ADR 0020 rest on numbers:
//
// 1. Which embedding model? It indexes the docs with each model in RAG_SPIKE_MODELS (default:
//    nomic-embed-text, all-minilm, qwen3-embedding:0.6b) and times it.
// 2. Does retrieval find the right file? 14 questions in spike-questions.json each name the file
//    that answers them; recall@5 is the share whose file is in the top five chunks, for keyword
//    search alone (FTS5 BM25), vectors alone and both merged by reciprocal rank fusion (RRF).
// 3. Does Node's built-in SQLite have FTS5 here? On Windows Node 24 it is checked, not assumed.
// 4. Which chunk size? `--chunk-sizes 800,1500,2500` re-runs the first model at each size.
//
// It needs Ollama running and the models pulled (`ollama pull nomic-embed-text` and so on); a model
// that is not pulled is reported and skipped. Nothing is committed: the result goes to
// reports/rag-spike/result.md and result.json, for the table in docs/STATUS.md.
//
// This is a throwaway measurement script, kept small on purpose. The real pipeline is built in
// packages/rag-engine (R1 onwards) with tests; nothing here is imported by it.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Folders and files the spike indexes, relative to the repository root. Nothing else is read. */
export const SPIKE_SOURCES = [
  { dir: 'docs', ext: '.md' },
  { dir: 'ai-kit', ext: '.md' },
  { dir: 'memories/repo/domain', ext: '.jsonl' },
  { file: 'README.md' },
  { file: 'CONTRIBUTING.md' },
];

/** Never indexed, even inside an allowed folder: secrets, generated output and dependencies. */
const SKIP = /(^|\/)(node_modules|\.aiqa|\.git|reports|dist|\.next)(\/|$)|(^|\/)\.env/;

/** True when a repository-relative path may be indexed. Exported for the unit test. */
export function isIndexable(relPath) {
  return !SKIP.test(relPath.replaceAll('\\', '/'));
}

/** Every indexable file under the spike's sources, as repository-relative paths with `/`. */
export function listSources(root) {
  const out = [];
  const walk = (rel, ext) => {
    const abs = path.join(root, rel);
    let entries;
    try {
      entries = readdirSync(abs, { withFileTypes: true });
    } catch {
      return; // A source folder that does not exist in this checkout is simply not indexed.
    }
    for (const entry of entries) {
      const child = `${rel}/${entry.name}`;
      if (!isIndexable(child)) continue;
      if (entry.isDirectory()) walk(child, ext);
      else if (entry.name.endsWith(ext)) out.push(child);
    }
  };
  for (const source of SPIKE_SOURCES) {
    if (source.file) {
      if (statSync(path.join(root, source.file), { throwIfNoEntry: false })) out.push(source.file);
    } else walk(source.dir, source.ext);
  }
  // Code-point order, the same on every machine (localeCompare depends on the locale).
  return out.sort((a, b) => (a === b ? 0 : a < b ? -1 : 1));
}

/**
 * Splits Markdown at headings (levels 1 to 3), then splits any section longer than `maxChars` at
 * paragraph breaks. Each chunk keeps its heading path ("Troubleshooting > AI features"), because a
 * paragraph without its heading often loses what it is about. Code fences are never split: a `#`
 * inside one is a comment, not a heading.
 */
export function chunkMarkdown(text, maxChars = 1500) {
  const sections = [];
  const trail = [];
  let current = { heading: '', lines: [] };
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const match = !inFence && /^(#{1,3})\s+(.*)$/.exec(line);
    if (match) {
      if (current.lines.join('').trim()) sections.push(current);
      const level = match[1].length;
      trail.length = level - 1;
      trail[level - 1] = match[2].trim();
      current = { heading: trail.filter(Boolean).join(' > '), lines: [line] };
    } else current.lines.push(line);
  }
  if (current.lines.join('').trim()) sections.push(current);

  const chunks = [];
  for (const section of sections) {
    const body = section.lines.join('\n').trim();
    if (body.length <= maxChars) {
      chunks.push({ heading: section.heading, text: body });
      continue;
    }
    let part = '';
    for (const paragraph of body.split(/\n\s*\n/)) {
      if (part && part.length + paragraph.length + 2 > maxChars) {
        chunks.push({ heading: section.heading, text: part });
        part = '';
      }
      part = part ? `${part}\n\n${paragraph}` : paragraph;
    }
    if (part) chunks.push({ heading: section.heading, text: part });
  }
  return chunks;
}

/** One chunk per JSONL record: a record is already one fact. Lines that are not JSON are skipped. */
export function chunkJsonl(text) {
  const chunks = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line);
      const heading = String(record.name ?? record.id ?? '');
      chunks.push({ heading, text: line });
    } catch {
      // A broken line in a memory file is the scanner's problem; the spike does not stop for it.
    }
  }
  return chunks;
}

/** Reads and chunks every source file. */
export function buildCorpus(root, maxChars) {
  const chunks = [];
  for (const file of listSources(root)) {
    const text = readFileSync(path.join(root, file), 'utf8');
    const parts = file.endsWith('.jsonl') ? chunkJsonl(text) : chunkMarkdown(text, maxChars);
    for (const part of parts) chunks.push({ file, ...part });
  }
  return chunks;
}

const STOP = new Set(
  'a an and are as at be by do does did for from how i if in is it of on or our the this to we what when where which who why with you your'.split(
    ' ',
  ),
);

/**
 * Turns a question into an FTS5 query: each meaningful word quoted (so `-`, `:` and `*` in a word
 * cannot be read as FTS5 syntax) and joined by OR, so a chunk does not need every word to match.
 */
export function toFtsQuery(question) {
  const words = question
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
  return [...new Set(words)].map((w) => `"${w}"`).join(' OR ');
}

/** Cosine similarity of two equal-length vectors. */
export function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * Reciprocal rank fusion: each list gives an item 1 / (k + rank), and the sums decide the order.
 * It needs no score calibration between BM25 and cosine, which live on different scales. k = 60 is
 * the value from the original paper (Cormack et al., 2009) and the usual default.
 */
export function rrf(lists, k = 60) {
  const scores = new Map();
  for (const list of lists) {
    list.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1)));
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** Share of questions whose expected file is among the files of the top `k` chunk ids. */
export function recallAtK(results, chunks, k = 5) {
  if (results.length === 0) return 0;
  let hits = 0;
  for (const { expect, ranked } of results) {
    const files = new Set(ranked.slice(0, k).map((id) => chunks[id].file));
    if (expect.some((f) => files.has(f))) hits++;
  }
  return hits / results.length;
}

/** Opens Node's SQLite; `node:sqlite` is loaded this way so an older Node fails with a clear message. */
function openSqlite() {
  try {
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
    return new DatabaseSync(':memory:');
  } catch (error) {
    throw new Error(`node:sqlite is not available on Node ${process.version}: ${error.message}`, {
      cause: error,
    });
  }
}

/** Checks FTS5 and bm25() work here, and returns a keyword index over the chunks. */
export function keywordIndex(chunks) {
  const db = openSqlite();
  db.exec("CREATE VIRTUAL TABLE chunks USING fts5(heading, body, tokenize='porter unicode61')");
  const insert = db.prepare('INSERT INTO chunks (rowid, heading, body) VALUES (?, ?, ?)');
  chunks.forEach((chunk, id) => insert.run(id + 1, chunk.heading, chunk.text));
  const search = db.prepare('SELECT rowid FROM chunks WHERE chunks MATCH ? ORDER BY bm25(chunks) LIMIT ?');
  return {
    search(question, limit = 20) {
      const query = toFtsQuery(question);
      if (!query) return [];
      return search.all(query, limit).map((row) => Number(row.rowid) - 1);
    },
    close: () => db.close(),
  };
}

async function ollamaModels(baseUrl) {
  const res = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(`Ollama answered ${res.status} on /api/tags`);
  const body = await res.json();
  return (body.models ?? []).map((m) => m.name);
}

/** Whether `wanted` is pulled: `all-minilm` matches `all-minilm:latest`. */
export function isPulled(installed, wanted) {
  return installed.some((name) => name === wanted || name === `${wanted}:latest`);
}

async function embed(baseUrl, model, input) {
  const res = await fetch(`${baseUrl}/api/embed`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, input, truncate: true }),
    signal: AbortSignal.timeout(600_000),
  });
  if (!res.ok) throw new Error(`Ollama /api/embed answered ${res.status} for ${model}`);
  const body = await res.json();
  return body.embeddings;
}

/** Chunk text as the model sees it: the heading path first, then the body. */
const embedText = (chunk) => `${chunk.file}\n${chunk.heading}\n\n${chunk.text}`;

/** Indexes, queries and scores one model at one chunk size. */
async function runModel({ baseUrl, model, chunks, questions, keyword, batch = 32 }) {
  const started = performance.now();
  const vectors = [];
  for (let i = 0; i < chunks.length; i += batch) {
    vectors.push(...(await embed(baseUrl, model, chunks.slice(i, i + batch).map(embedText))));
  }
  const indexSeconds = (performance.now() - started) / 1000;

  const vectorResults = [];
  const hybridResults = [];
  let queryMs = 0;
  for (const { q, expect } of questions) {
    const t = performance.now();
    const [qv] = await embed(baseUrl, model, [q]);
    queryMs += performance.now() - t;
    const byVector = vectors
      .map((v, id) => ({ id, score: cosine(qv, v) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)
      .map((r) => r.id);
    vectorResults.push({ expect, ranked: byVector });
    hybridResults.push({ expect, ranked: rrf([keyword.search(q), byVector]) });
  }
  const dims = vectors[0]?.length ?? 0;
  return {
    model,
    chunks: chunks.length,
    dims,
    indexSeconds: Number(indexSeconds.toFixed(1)),
    chunksPerSecond: Number((chunks.length / indexSeconds).toFixed(1)),
    queryMs: Math.round(queryMs / questions.length),
    vectorBytes: chunks.length * dims * 4,
    recallVector: recallAtK(vectorResults, chunks),
    recallHybrid: recallAtK(hybridResults, chunks),
  };
}

/** The Markdown table for docs/STATUS.md. Exported for the unit test. */
export function toMarkdown(report) {
  const pct = (n) => `${Math.round(n * 100)} %`;
  const lines = [
    `R0 spike, ${report.date}, Node ${report.node} on ${report.platform}, FTS5: ${report.fts5}.`,
    `${report.files} files, ${report.questions} questions; keyword-only (BM25) recall@5 at ${report.chunkSize} characters: ${pct(report.recallKeyword)}.`,
    '',
    '| Model | Chunk size | Chunks | Dims | Index time | Chunks/s | Query embed | Vector recall@5 | Hybrid recall@5 |',
    '| ----- | ---------- | ------ | ---- | ---------- | -------- | ----------- | --------------- | --------------- |',
  ];
  for (const r of report.runs) {
    if (r.skipped) {
      lines.push(`| ${r.model} | | | | ${r.skipped} | | | | |`);
      continue;
    }
    lines.push(
      `| ${r.model} | ${r.chunkSize} | ${r.chunks} | ${r.dims} | ${r.indexSeconds} s | ${r.chunksPerSecond} | ${r.queryMs} ms | ${pct(r.recallVector)} | ${pct(r.recallHybrid)} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** Reads `--chunk-sizes 800,1500` from argv; the default is one run at 1500. */
export function parseChunkSizes(argv) {
  const index = argv.indexOf('--chunk-sizes');
  if (index === -1) return [1500];
  const sizes = String(argv[index + 1] ?? '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 200);
  if (sizes.length === 0) throw new Error('--chunk-sizes needs numbers of 200 or more, e.g. 800,1500');
  return sizes;
}

async function main() {
  const root = process.cwd();
  const baseUrl = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
  const models = (process.env.RAG_SPIKE_MODELS ?? 'nomic-embed-text,all-minilm,qwen3-embedding:0.6b')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const sizes = parseChunkSizes(process.argv.slice(2));
  const { questions } = JSON.parse(readFileSync(new URL('./spike-questions.json', import.meta.url), 'utf8'));

  let installed;
  try {
    installed = await ollamaModels(baseUrl);
  } catch (error) {
    console.error(`Ollama is not reachable at ${baseUrl} (${error.message}). Start it and retry.`);
    process.exitCode = 1;
    return;
  }

  const baseChunks = buildCorpus(root, sizes[0]);
  const keyword = keywordIndex(baseChunks);
  const keywordResults = questions.map(({ q, expect }) => ({ expect, ranked: keyword.search(q) }));
  const report = {
    date: new Date().toISOString().slice(0, 10),
    node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    fts5: 'yes (bm25 ranking works)',
    files: listSources(root).length,
    questions: questions.length,
    chunkSize: sizes[0],
    recallKeyword: recallAtK(keywordResults, baseChunks),
    runs: [],
  };

  for (const [modelIndex, model] of models.entries()) {
    if (!isPulled(installed, model)) {
      report.runs.push({ model, skipped: `not pulled: ollama pull ${model}` });
      continue;
    }
    // Every model at the first size; only the first model at the other sizes, to keep it short.
    for (const size of modelIndex === 0 ? sizes : sizes.slice(0, 1)) {
      const chunks = size === sizes[0] ? baseChunks : buildCorpus(root, size);
      const kw = size === sizes[0] ? keyword : keywordIndex(chunks);
      console.log(`Indexing ${chunks.length} chunks with ${model} at ${size} characters…`);
      const result = await runModel({ baseUrl, model, chunks, questions, keyword: kw });
      report.runs.push({ ...result, chunkSize: size });
      if (kw !== keyword) kw.close();
    }
  }
  keyword.close();

  const outDir = path.join(root, 'reports', 'rag-spike');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'result.json'), `${JSON.stringify(report, null, 2)}\n`);
  const markdown = toMarkdown(report);
  writeFileSync(path.join(outDir, 'result.md'), markdown);
  console.log(`\n${markdown}\nWritten to reports/rag-spike/result.md and result.json.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
