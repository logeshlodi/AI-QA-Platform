// Unit tests for choosing the embedder and opening the vector store from the settings.
import { describe, expect, it, vi, afterEach } from 'vitest';
import { parseEnv } from '@aiqa/shared';
import { chooseEmbedder, openStore, OllamaEmbedder } from '@aiqa/rag-engine';

const env = (vars: Record<string, string>) => parseEnv(vars);

describe('chooseEmbedder', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uses what was asked for none and fake', async () => {
    expect((await chooseEmbedder('none', env({}))).embedder.model).toBe('none');
    expect((await chooseEmbedder('fake', env({}))).embedder.model).toBe('fake-256');
  });

  it('is keyword-only when AI is off (ADR 0004), without calling Ollama', async () => {
    const spy = vi.spyOn(OllamaEmbedder.prototype, 'isAvailable');
    const { embedder, reason } = await chooseEmbedder('auto', env({}));
    expect(embedder.model).toBe('none');
    expect(reason).toMatch(/AI_ENABLED/);
    expect(spy).not.toHaveBeenCalled();
  });

  it('falls back to keyword-only when the model does not answer, and uses it when it does', async () => {
    const spy = vi.spyOn(OllamaEmbedder.prototype, 'isAvailable').mockResolvedValue(false);
    const off = await chooseEmbedder('auto', env({ AI_ENABLED: 'true' }));
    expect(off.embedder.model).toBe('none');
    expect(off.reason).toMatch(/ollama pull all-minilm/);
    spy.mockResolvedValue(true);
    expect((await chooseEmbedder('auto', env({ AI_ENABLED: 'true' }))).embedder.model).toBe('all-minilm');
  });

  it('insists on the model when asked for ollama', async () => {
    vi.spyOn(OllamaEmbedder.prototype, 'isAvailable').mockResolvedValue(false);
    await expect(chooseEmbedder('ollama', env({ RAG_EMBED_MODEL: 'nomic-embed-text' }))).rejects.toThrow(
      /ollama pull nomic-embed-text/,
    );
  });
});

describe('openStore', () => {
  it('opens memory, and pgvector only with a database URL', async () => {
    expect(openStore('memory').kind).toBe('memory');
    expect(() => openStore('pgvector', undefined, undefined)).toThrow(/RAG_DATABASE_URL/);
    const pg = openStore('pgvector', undefined, 'postgres://aiqa:aiqa@localhost:5433/rag');
    expect(pg).toMatchObject({ kind: 'pgvector', location: 'postgres:rag' });
    await pg.close();
  });
});
