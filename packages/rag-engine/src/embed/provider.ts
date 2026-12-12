/**
 * What text is embedded for. Some models are trained with a different prefix for documents and for
 * questions (nomic-embed-text: "search_document: " and "search_query: "), and score better with it.
 */
export type EmbedPurpose = 'document' | 'query';

/**
 * Turns text into vectors. Mirrors `LlmProvider` in @aiqa/ai-engine: a name, an availability check,
 * and one operation, so a fake can stand in for the real model in every unit test.
 */
export interface EmbeddingProvider {
  /** "ollama:nomic-embed-text", "fake", "none". */
  readonly name: string;
  /** The model name recorded in the index; "none" means keyword-only. */
  readonly model: string;
  isAvailable(): Promise<boolean>;
  /** One vector per text, in order. All vectors from one provider have the same length. */
  embed(texts: string[], purpose: EmbedPurpose): Promise<Float32Array[]>;
}

/**
 * Used when AI is off or no model answers: the index is built for keyword search only, which needs
 * no model at all (ADR 0004: every AI path has a non-AI fallback).
 */
export class NoEmbedder implements EmbeddingProvider {
  readonly name = 'none';
  readonly model = 'none';
  async isAvailable(): Promise<boolean> {
    return true;
  }
  async embed(texts: string[]): Promise<Float32Array[]> {
    return texts.map(() => new Float32Array(0));
  }
}

/** Scales a vector to length 1, so a dot product is the cosine. A zero vector stays zero. */
export function normalize(vector: Float32Array): Float32Array {
  let sum = 0;
  for (const value of vector) sum += value * value;
  if (sum === 0) return vector;
  const length = Math.sqrt(sum);
  return vector.map((value) => value / length);
}

/** Cosine similarity of two equal-length vectors; 0 when either is all zeros. */
export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) {
    throw new Error(`cosine: vectors of length ${a.length} and ${b.length} cannot be compared`);
  }
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] as number;
    const y = b[i] as number;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
