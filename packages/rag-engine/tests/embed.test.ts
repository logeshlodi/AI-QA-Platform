// Unit tests for the vector helpers and the fake, none and Ollama embedders.
import { describe, expect, it } from 'vitest';
import { cosine, FakeEmbedder, NoEmbedder, normalize, OllamaEmbedder, purposePrefix } from '@aiqa/rag-engine';

describe('vector helpers', () => {
  it('normalizes to length 1 and leaves a zero vector alone', () => {
    const v = normalize(Float32Array.from([3, 4]));
    expect(v[0]).toBeCloseTo(0.6);
    expect(v[1]).toBeCloseTo(0.8);
    expect([...normalize(new Float32Array(2))]).toEqual([0, 0]);
  });

  it('refuses to compare vectors of two lengths', () => {
    expect(() => cosine(new Float32Array(2), new Float32Array(3))).toThrow();
  });
});

describe('FakeEmbedder', () => {
  it('is deterministic and puts texts that share words closer together', async () => {
    const fake = new FakeEmbedder(128);
    const [a, b, c] = await fake.embed([
      'login page timeout',
      'login page timeout error',
      'invoice totals in euros',
    ]);
    const [again] = await new FakeEmbedder(128).embed(['login page timeout']);
    expect([...(again as Float32Array)]).toEqual([...(a as Float32Array)]);
    expect(cosine(a as Float32Array, b as Float32Array)).toBeGreaterThan(
      cosine(a as Float32Array, c as Float32Array),
    );
    expect(fake.calls).toHaveLength(1);
    expect(fake.model).toBe('fake-128');
  });
});

describe('NoEmbedder', () => {
  it('is the keyword-only model', async () => {
    const none = new NoEmbedder();
    expect(none.model).toBe('none');
    expect(await none.isAvailable()).toBe(true);
  });
});

describe('OllamaEmbedder', () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

  it('adds nomic prefixes only for nomic models', () => {
    expect(purposePrefix('nomic-embed-text', 'query')).toBe('search_query: ');
    expect(purposePrefix('nomic-embed-text:v1.5', 'document')).toBe('search_document: ');
    expect(purposePrefix('all-minilm', 'query')).toBe('');
  });

  it('sends batches with the prefix and normalizes what comes back', async () => {
    const sent: { input: string[] }[] = [];
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { input: string[] };
      sent.push(body);
      return ok({ embeddings: body.input.map(() => [3, 4]) });
    }) as typeof fetch;
    const ollama = new OllamaEmbedder({
      baseUrl: 'http://x',
      model: 'nomic-embed-text',
      batchSize: 2,
      fetchImpl,
    });
    const vectors = await ollama.embed(['a', 'b', 'c'], 'document');
    expect(sent.map((s) => s.input)).toEqual([
      ['search_document: a', 'search_document: b'],
      ['search_document: c'],
    ]);
    expect(vectors).toHaveLength(3);
    expect(vectors[0]?.[1]).toBeCloseTo(0.8);
  });

  it('fails with the status, or when the vector count is wrong', async () => {
    const bad = new OllamaEmbedder({
      baseUrl: 'http://x',
      model: 'm',
      fetchImpl: (async () => new Response('model not found', { status: 404 })) as typeof fetch,
    });
    await expect(bad.embed(['a'], 'query')).rejects.toThrow(/404 for model m: model not found/);
    const short = new OllamaEmbedder({
      baseUrl: 'http://x',
      model: 'm',
      fetchImpl: (async () => ok({ embeddings: [] })) as typeof fetch,
    });
    await expect(short.embed(['a'], 'query')).rejects.toThrow(/0 vectors for 1 texts/);
  });

  it('is available only when the model is pulled, and never throws', async () => {
    const tags = (names: string[]) =>
      (async () => ok({ models: names.map((name) => ({ name })) })) as typeof fetch;
    expect(
      await new OllamaEmbedder({
        baseUrl: 'http://x',
        model: 'nomic-embed-text',
        fetchImpl: tags(['nomic-embed-text:latest']),
      }).isAvailable(),
    ).toBe(true);
    expect(
      await new OllamaEmbedder({
        baseUrl: 'http://x',
        model: 'nomic-embed-text',
        fetchImpl: tags(['qwen3:8b']),
      }).isAvailable(),
    ).toBe(false);
    const down = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;
    expect(await new OllamaEmbedder({ baseUrl: 'http://x', model: 'm', fetchImpl: down }).isAvailable()).toBe(
      false,
    );
  });
});
