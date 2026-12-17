// Query rewriting and multi-query retrieval (Phase 11, A5): the rules, the model's guard rails, and
// the merge of several searches.
import { describe, expect, it } from 'vitest';
import type { CompletionRequest, LlmProvider } from '@aiqa/ai-engine';
import {
  chooseRewriter,
  distinctRewrites,
  indexDocuments,
  MAX_REWRITES,
  MemoryVectorStore,
  modelRewriter,
  multiQuerySearch,
  NoEmbedder,
  rulesRewriter,
  search,
  splitIdentifiers,
  swapSynonyms,
} from '@aiqa/rag-engine';
import type { SourceDocument } from '@aiqa/rag-engine';

const doc = (p: string, text: string): SourceDocument => ({
  path: p,
  source: 'docs',
  kind: 'markdown',
  text,
  trust: 'trusted',
});

async function keywordIndex() {
  const store = new MemoryVectorStore();
  const embedder = new NoEmbedder();
  await indexDocuments({
    store,
    embedder,
    documents: [
      doc(
        'docs/intermittent.md',
        '# Intermittent failures\n\nA test that fails now and then is quarantined.',
      ),
      doc('docs/store.md', '# Run store\n\nRuns are kept in SQLite behind the run store interface.'),
      doc('docs/other.md', '# Other\n\nNothing to do with tests that fail.'),
    ],
  });
  return { store, embedder };
}

/** A model that replies with whatever the test scripts, and records what it was asked. */
function scripted(
  reply: string | (() => string),
  available = true,
): LlmProvider & { calls: CompletionRequest[] } {
  const calls: CompletionRequest[] = [];
  return {
    name: 'scripted',
    calls,
    isAvailable: async () => available,
    complete: async (request) => {
      calls.push(request);
      return typeof reply === 'string' ? reply : reply();
    },
  };
}

describe('the rules rewriter', () => {
  it('splits code names into words', () => {
    expect(splitIdentifiers('where is runStore saved')).toBe('where is run Store saved');
    expect(splitIdentifiers('order-service and AGENT_PROVIDER')).toBe('order service and AGENT PROVIDER');
  });

  it('swaps testing synonyms and keeps the rest of the query as it was', () => {
    expect(swapSynonyms('Why is my e2e test flaky?')).toBe('Why is my end-to-end test intermittent?');
    expect(swapSynonyms('nothing to swap here')).toBeUndefined();
  });

  it('gives each wording once, never the query itself, and at most the cap', () => {
    expect(distinctRewrites('a b', ['A  B', 'c', 'c ', 'd', 'e', 'f'])).toEqual(['c', 'd', 'e']);
    expect(MAX_REWRITES).toBe(3);
  });

  it('returns nothing for a plain question, so the search is the plain one', async () => {
    expect(await rulesRewriter('how are runs kept')).toEqual([]);
    expect(await rulesRewriter('where is runStore')).toEqual(['where is run Store']);
  });
});

describe('the model rewriter', () => {
  it('uses the wordings the model sends, without the query and its duplicates', async () => {
    const llm = scripted(JSON.stringify({ queries: ['tests that fail now and then', 'Flaky tests?', 'x'] }));
    const rewrites = await modelRewriter(llm)('flaky tests?');
    expect(rewrites).toEqual(['tests that fail now and then', 'x']);
    expect(llm.calls[0]?.json).toBe(true);
  });

  it('falls back to the rules when the model is off, fails or sends something else', async () => {
    const rules = await rulesRewriter('where is runStore');
    expect(await modelRewriter(scripted('{}', false))('where is runStore')).toEqual(rules);
    expect(await modelRewriter(scripted('not json'))('where is runStore')).toEqual(rules);
    expect(await modelRewriter(scripted('{"answer":"run the tests"}'))('where is runStore')).toEqual(rules);
    const failing = scripted(() => {
      throw new Error('timed out');
    });
    expect(await modelRewriter(failing)('where is runStore')).toEqual(rules);
  });

  it('drops control characters from what the model sends', async () => {
    const llm = scripted(JSON.stringify({ queries: ['run\u001b[2J store'] }));
    expect(await modelRewriter(llm)('runs')).toEqual(['run [2J store']);
  });

  it('is chosen only for the model mode, and only with a model', () => {
    expect(chooseRewriter('none')).toBeUndefined();
    expect(chooseRewriter('rules', scripted('{}'))).toBe(rulesRewriter);
    expect(chooseRewriter('model')).toBe(rulesRewriter);
    expect(chooseRewriter('model', scripted('{}'))).not.toBe(rulesRewriter);
  });
});

describe('multi-query search', () => {
  it('is the plain search when there is no rewriter', async () => {
    const { store, embedder } = await keywordIndex();
    const plain = await search({ store, embedder, query: 'run store', topK: 2 });
    const multi = await multiQuerySearch({ store, embedder, query: 'run store', topK: 2 });
    expect(multi.hits).toEqual(plain.hits);
    expect(multi.queries).toEqual(['run store']);
    expect(multi.mode).toBe('keyword');
  });

  it('finds what only another wording matches, and lists every wording searched', async () => {
    const { store, embedder } = await keywordIndex();
    const plain = await search({ store, embedder, query: 'flaky', topK: 3 });
    expect(plain.hits.map((h) => h.chunk.path)).not.toContain('docs/intermittent.md');
    const multi = await multiQuerySearch({
      store,
      embedder,
      query: 'flaky',
      topK: 3,
      rewriter: rulesRewriter,
    });
    expect(multi.queries).toEqual(['flaky', 'intermittent']);
    expect(multi.hits[0]?.chunk.path).toBe('docs/intermittent.md');
  });

  it('keeps the filter on every wording', async () => {
    const { store, embedder } = await keywordIndex();
    const multi = await multiQuerySearch({
      store,
      embedder,
      query: 'flaky',
      topK: 3,
      filter: { sources: ['code'] },
      rewriter: rulesRewriter,
    });
    expect(multi.hits).toEqual([]);
  });
});
