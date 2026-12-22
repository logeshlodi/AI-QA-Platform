// Ask the docs on the server: checks the question, searches the knowledge index and asks a model to
// answer with citations.
import fs from 'node:fs';
import type { ModelChoice } from '@aiqa/ai-agents';
import {
  ask,
  chooseEmbedder,
  citeLabel,
  openStore,
  type AskOutcome,
  type VectorStore,
} from '@aiqa/rag-engine/serve';
import type { Env } from '@aiqa/shared';
import { generateText } from 'ai';
import { z } from 'zod';
import type { DocsAnswer, DocsSource } from './docs-view';

export { citationParts, type DocsAnswer, type DocsSource } from './docs-view';

/** What the browser sends to "Ask the docs". */
export const DocsQuestion = z.object({
  question: z.string().trim().min(3, 'Ask a question of at least three letters.').max(500),
  trustedOnly: z.boolean().optional(),
});
export type DocsQuestion = z.infer<typeof DocsQuestion>;

const EXCERPT = 280;

/** An excerpt on one line, cut at a word. */
export function excerpt(text: string, max = EXCERPT): string {
  const flat = text.replaceAll(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The pipeline's outcome as the panel shows it. */
export function toDocsAnswer(outcome: AskOutcome): DocsAnswer {
  const chunks = outcome.search.hits.map((h) => h.chunk);
  const sources: DocsSource[] = outcome.sources.map((s) => {
    const chunk = chunks.find((c) => c.path === s.path && c.heading === s.heading && c.line === s.line);
    return {
      n: s.n,
      label: citeLabel(s),
      path: s.path,
      ...(s.line ? { line: s.line } : {}),
      source: chunk?.source ?? '',
      trust: s.trust,
      excerpt: excerpt(chunk?.text ?? ''),
    };
  });
  const base = { mode: outcome.search.mode, sources };
  if (outcome.kind === 'answer') return { state: 'answer', text: outcome.answer, ...base };
  const reason =
    outcome.kind === 'not-in-docs'
      ? (outcome.reason ?? 'the documents do not say')
      : [outcome.reason, outcome.search.note].filter(Boolean).join('; ');
  return { state: outcome.kind, reason, ...base };
}

/**
 * The chat's model as the pipeline's LlmProvider, so the panel answers with the same model as the
 * chat (a local Ollama model, or AGENT_PROVIDER=openai-compatible) and the specs can use the stub.
 */
export function modelProvider(choice: ModelChoice) {
  return {
    name: choice.label,
    isAvailable: async () => Boolean(choice.model),
    async complete(request: { system?: string; prompt: string; timeoutMs?: number }): Promise<string> {
      if (!choice.model) throw new Error('no model is configured');
      const { text } = await generateText({
        model: choice.model,
        ...(request.system ? { system: request.system } : {}),
        prompt: request.prompt,
        ...(request.timeoutMs ? { abortSignal: AbortSignal.timeout(request.timeoutMs) } : {}),
      });
      return text;
    },
  };
}

/** Why the panel cannot search here, or undefined when it can. */
export function docsOff(env: Env, indexFile: string): string | undefined {
  if (!env.RAG_ENABLED)
    return 'The knowledge index is off here (RAG_ENABLED is not true). Set RAG_ENABLED=true and run pnpm aiqa rag index.';
  if (env.RAG_STORE === 'sqlite' && !fs.existsSync(indexFile))
    return 'There is no knowledge index yet. Run pnpm aiqa rag index on this machine.';
  if (env.RAG_STORE === 'pgvector' && !env.RAG_DATABASE_URL)
    return 'RAG_STORE=pgvector needs RAG_DATABASE_URL.';
  return undefined;
}

export interface AskDocsDeps {
  env: Env;
  indexFile: string;
  model: ModelChoice;
  /** Injected by the unit tests; otherwise the configured store, opened for this question only. */
  store?: () => VectorStore | Promise<VectorStore>;
}

/** Answers one question from the knowledge index: searched, then answered and cited, or the sources. */
export async function askDocs(question: DocsQuestion, deps: AskDocsDeps): Promise<DocsAnswer> {
  const off = docsOff(deps.env, deps.indexFile);
  if (off && !deps.store) return { state: 'off', reason: off, sources: [] };
  const store = deps.store
    ? await deps.store()
    : openStore(deps.env.RAG_STORE, deps.indexFile, deps.env.RAG_DATABASE_URL);
  try {
    const { embedder } = await chooseEmbedder('auto', deps.env);
    const outcome = await ask({
      store,
      embedder,
      llm: modelProvider(deps.model),
      query: question.question,
      topK: deps.env.RAG_TOP_K,
      ...(question.trustedOnly ? { filter: { trustedOnly: true } } : {}),
      timeoutMs: deps.env.OLLAMA_TIMEOUT_MS,
      minSimilarity: deps.env.RAG_MIN_SIMILARITY,
    });
    return toDocsAnswer(outcome);
  } finally {
    await store.close();
  }
}
