// Where the index lives and how a pipeline is put together from the environment.
import path from 'node:path';
import { loadEnv, type Env } from '@aiqa/shared';
import type { EmbeddingProvider } from './embed/provider';
import { NoEmbedder } from './embed/provider';
import { OllamaEmbedder } from './embed/ollama';
import { FakeEmbedder } from './embed/fake';
import { MemoryVectorStore } from './store/memory';
import { PgVectorStore } from './store/pgvector';
import { SqliteVectorStore } from './store/sqlite';
import type { VectorStore } from './store/store';

/** The repository root: this file is packages/rag-engine/src/config.ts. */
export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
/** `.aiqa/` is git-ignored, so the index is never committed. */
export const RAG_DIR = path.join(REPO_ROOT, '.aiqa', 'rag');
export const RAG_INDEX_FILE = path.join(RAG_DIR, 'index.db');
/** The agents' decisions log (written by @aiqa/ai-agents). */
export const DECISIONS_FILE = path.join(REPO_ROOT, '.aiqa', 'agents', 'decisions.jsonl');
/** What `aiqa rag sync` fetched from Jira, Confluence and the GitHub Wiki (Phase 12, I2). */
export const KNOWLEDGE_DIR = path.join(REPO_ROOT, '.aiqa', 'knowledge');

export type EmbedderChoice = 'auto' | 'ollama' | 'fake' | 'none';

/**
 * The embedder to use. `auto` (the default) follows ADR 0004: Ollama when AI_ENABLED is true and the
 * model answers, otherwise none, which builds a keyword-only index. `ollama` insists on the model;
 * `fake` is the deterministic stand-in, for trying the pipeline without one.
 */
export async function chooseEmbedder(
  choice: EmbedderChoice = 'auto',
  env: Env = loadEnv(),
): Promise<{ embedder: EmbeddingProvider; reason: string }> {
  if (choice === 'none') return { embedder: new NoEmbedder(), reason: 'keyword-only, as asked' };
  if (choice === 'fake') return { embedder: new FakeEmbedder(), reason: 'the fake embedder, as asked' };
  const ollama = new OllamaEmbedder({ baseUrl: env.OLLAMA_URL, model: env.RAG_EMBED_MODEL });
  if (choice === 'ollama') {
    if (!(await ollama.isAvailable())) {
      throw new Error(
        `The embedding model ${env.RAG_EMBED_MODEL} is not available at ${env.OLLAMA_URL}. Start Ollama and run: ollama pull ${env.RAG_EMBED_MODEL}`,
      );
    }
    return { embedder: ollama, reason: `${env.RAG_EMBED_MODEL} on Ollama` };
  }
  if (!env.AI_ENABLED) return { embedder: new NoEmbedder(), reason: 'keyword-only: AI_ENABLED is not true' };
  if (!(await ollama.isAvailable())) {
    return {
      embedder: new NoEmbedder(),
      reason: `keyword-only: ${env.RAG_EMBED_MODEL} did not answer at ${env.OLLAMA_URL} (ollama pull ${env.RAG_EMBED_MODEL})`,
    };
  }
  return { embedder: ollama, reason: `${env.RAG_EMBED_MODEL} on Ollama` };
}

/** Opens the configured store: the SQLite file, or pgvector at `databaseUrl` (refused with a reason without one). */
export function openStore(
  kind: Env['RAG_STORE'] = loadEnv().RAG_STORE,
  file = RAG_INDEX_FILE,
  databaseUrl: string | undefined = kind === 'pgvector' ? loadEnv().RAG_DATABASE_URL : undefined,
): VectorStore {
  if (kind === 'memory') return new MemoryVectorStore();
  if (kind === 'pgvector') {
    if (!databaseUrl) throw new Error('RAG_STORE=pgvector needs RAG_DATABASE_URL (see .env.example).');
    return new PgVectorStore(databaseUrl);
  }
  return new SqliteVectorStore(file);
}
