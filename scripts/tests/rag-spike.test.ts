// Unit tests for the RAG spike: what it indexes, how it chunks, and search and scoring.
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain ESM script with no type declarations
import * as spikeModule from '../rag/spike.mjs';

interface Chunk {
  file: string;
  heading: string;
  text: string;
}
const spike = spikeModule as {
  isIndexable: (p: string) => boolean;
  chunkMarkdown: (text: string, maxChars?: number) => { heading: string; text: string }[];
  chunkJsonl: (text: string) => { heading: string; text: string }[];
  toFtsQuery: (q: string) => string;
  cosine: (a: number[], b: number[]) => number;
  rrf: (lists: number[][], k?: number) => number[];
  recallAtK: (results: { expect: string[]; ranked: number[] }[], chunks: Chunk[], k?: number) => number;
  keywordIndex: (chunks: Chunk[]) => { search: (q: string) => number[]; close: () => void };
  isPulled: (installed: string[], wanted: string) => boolean;
  parseChunkSizes: (argv: string[]) => number[];
  toMarkdown: (report: unknown) => string;
};

describe('rag spike: what it indexes', () => {
  it('skips secrets, dependencies and generated output, even inside an allowed folder', () => {
    expect(spike.isIndexable('docs/secrets.md')).toBe(true);
    expect(spike.isIndexable('docs/.env.example')).toBe(false);
    expect(spike.isIndexable('docs/node_modules/x/README.md')).toBe(false);
    expect(spike.isIndexable('.aiqa/rag/index.db')).toBe(false);
    expect(spike.isIndexable('docs\\reports\\run.md')).toBe(false);
  });
});

describe('rag spike: chunking', () => {
  it('splits Markdown at headings and keeps the heading path', () => {
    const chunks = spike.chunkMarkdown('# Guide\nintro\n## Install\nrun pnpm\n### Windows\nuse PowerShell');
    expect(chunks.map((c) => c.heading)).toEqual(['Guide', 'Guide > Install', 'Guide > Install > Windows']);
  });

  it('does not treat a # inside a code fence as a heading', () => {
    const chunks = spike.chunkMarkdown('# Shell\n```bash\n# a comment\nls\n```\nafter');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toContain('# a comment');
  });

  it('splits a long section at paragraph breaks, never mid-paragraph', () => {
    const para = 'word '.repeat(60).trim();
    const chunks = spike.chunkMarkdown(`# Long\n\n${para}\n\n${para}\n\n${para}`, 400);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.heading).toBe('Long');
    expect(chunks.map((c) => c.text).join('\n\n')).toContain(para);
  });

  it('makes one chunk per JSONL record and skips lines that are not JSON', () => {
    const chunks = spike.chunkJsonl('{"id":"a","name":"orders table"}\nnot json\n\n{"id":"b"}');
    expect(chunks.map((c) => c.heading)).toEqual(['orders table', 'b']);
  });
});

describe('rag spike: search and scoring', () => {
  it('quotes every word of a question for FTS5 and drops stop words', () => {
    expect(spike.toFtsQuery('Why does the run-history use SQLite?')).toBe(
      '"run" OR "history" OR "use" OR "sqlite"',
    );
    expect(spike.toFtsQuery('why is it')).toBe('');
  });

  it('scores identical vectors 1, opposite -1 and a zero vector 0', () => {
    expect(spike.cosine([1, 2], [1, 2])).toBeCloseTo(1);
    expect(spike.cosine([1, 0], [-1, 0])).toBeCloseTo(-1);
    expect(spike.cosine([0, 0], [1, 1])).toBe(0);
  });

  it('puts an item that both lists rank highly first when fusing', () => {
    expect(spike.rrf([[1, 2, 3], [3, 2, 1], [2]])[0]).toBe(2);
  });

  it('counts a question as found when its file is in the top k', () => {
    const chunks: Chunk[] = [
      { file: 'a.md', heading: '', text: '' },
      { file: 'b.md', heading: '', text: '' },
    ];
    const results = [
      { expect: ['b.md'], ranked: [0, 1] },
      { expect: ['c.md'], ranked: [0, 1] },
    ];
    expect(spike.recallAtK(results, chunks, 2)).toBe(0.5);
    expect(spike.recallAtK(results, chunks, 1)).toBe(0);
    expect(spike.recallAtK([], chunks)).toBe(0);
  });

  it('finds a chunk by keyword with FTS5 and BM25 in Node’s SQLite', () => {
    const index = spike.keywordIndex([
      { file: 'a.md', heading: 'Kafka', text: 'Orders are published to a topic' },
      { file: 'b.md', heading: 'Secrets', text: 'Rotate a leaked token at once' },
    ]);
    expect(index.search('what if a token leaked?')).toEqual([1]);
    index.close();
  });
});

describe('rag spike: options and report', () => {
  it('matches a model pulled with the latest tag', () => {
    expect(spike.isPulled(['all-minilm:latest'], 'all-minilm')).toBe(true);
    expect(spike.isPulled(['qwen3-embedding:0.6b'], 'qwen3-embedding:4b')).toBe(false);
  });

  it('reads chunk sizes and refuses nonsense', () => {
    expect(spike.parseChunkSizes([])).toEqual([1500]);
    expect(spike.parseChunkSizes(['--chunk-sizes', '800,2500'])).toEqual([800, 2500]);
    expect(() => spike.parseChunkSizes(['--chunk-sizes', 'big'])).toThrow(/200 or more/);
  });

  it('writes one table row per run and says how to pull a missing model', () => {
    const md = spike.toMarkdown({
      date: '2026-12-12',
      node: '24.22.3',
      platform: 'win32 x64',
      fts5: 'yes',
      files: 215,
      questions: 14,
      chunkSize: 1500,
      recallKeyword: 0.93,
      runs: [
        {
          model: 'nomic-embed-text',
          chunkSize: 1500,
          chunks: 1094,
          dims: 768,
          indexSeconds: 61.2,
          chunksPerSecond: 17.9,
          queryMs: 80,
          recallVector: 0.86,
          recallHybrid: 1,
        },
        { model: 'all-minilm', skipped: 'not pulled: ollama pull all-minilm' },
      ],
    });
    expect(md).toContain('| nomic-embed-text | 1500 | 1094 | 768 | 61.2 s | 17.9 | 80 ms | 86 % | 100 % |');
    expect(md).toContain('ollama pull all-minilm');
    expect(md).toContain('recall@5 at 1500 characters: 93 %');
  });
});
