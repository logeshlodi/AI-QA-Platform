// The Ollama embedder: turns passages into vectors through a local model, in batches.
import type { EmbeddingProvider, EmbedPurpose } from './provider';
import { normalize } from './provider';

export interface OllamaEmbedderOptions {
  baseUrl: string;
  model: string;
  /** Texts per request. Ollama embeds a batch in one call, which is much faster than one by one. */
  batchSize?: number;
  /** Per-request limit. The first request loads the model into memory, which is slow on a CPU. */
  timeoutMs?: number;
  /** Injected in unit tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

/**
 * Prefixes some models were trained with. nomic-embed-text documents them as required; the others
 * in the R0 comparison (all-minilm, qwen3-embedding) take plain text.
 */
export function purposePrefix(model: string, purpose: EmbedPurpose): string {
  if (model.startsWith('nomic-embed-text')) {
    return purpose === 'query' ? 'search_query: ' : 'search_document: ';
  }
  return '';
}

/** Embeddings from a local Ollama server's `/api/embed` (https://github.com/ollama/ollama, MIT). */
export class OllamaEmbedder implements EmbeddingProvider {
  readonly name: string;
  readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: OllamaEmbedderOptions) {
    this.model = options.model;
    this.name = `ollama:${options.model}`;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /** True only when the server answers and the model is pulled. */
  async isAvailable(): Promise<boolean> {
    try {
      const res = await this.fetchImpl(`${this.options.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { models?: { name: string }[] };
      const wanted = this.model;
      return (body.models ?? []).some((m) => m.name === wanted || m.name === `${wanted}:latest`);
    } catch {
      return false;
    }
  }

  async embed(texts: string[], purpose: EmbedPurpose): Promise<Float32Array[]> {
    const prefix = purposePrefix(this.model, purpose);
    const size = this.options.batchSize ?? 32;
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += size) {
      const batch = texts.slice(i, i + size).map((t) => prefix + t);
      const res = await this.fetchImpl(`${this.options.baseUrl}/api/embed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 300_000),
        // truncate: a chunk longer than the model's context is cut, not refused.
        body: JSON.stringify({ model: this.model, input: batch, truncate: true }),
      });
      if (!res.ok) {
        throw new Error(
          `OllamaEmbedder.embed → ${res.status} for model ${this.model}: ${(await res.text()).slice(0, 200)}`,
        );
      }
      const body = (await res.json()) as { embeddings?: number[][] };
      const vectors = body.embeddings ?? [];
      if (vectors.length !== batch.length) {
        throw new Error(
          `OllamaEmbedder.embed → ${vectors.length} vectors for ${batch.length} texts from model ${this.model}`,
        );
      }
      for (const v of vectors) out.push(normalize(Float32Array.from(v)));
    }
    return out;
  }
}
