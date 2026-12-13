import { contentHash } from '../hash';
import type { EmbeddingProvider } from './provider';
import { normalize } from './provider';

/** Lower-case words and numbers, the same split the keyword search uses. */
export function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
}

/**
 * A deterministic embedder for tests and for trying the pipeline without a model. It uses the
 * "hashing trick": each word and each pair of neighbouring words adds 1 to one of `dims` slots
 * picked by its hash. Texts that share words get similar vectors, so search results are meaningful
 * enough to test ranking, and the same text always gives the same vector, on every machine.
 * It knows nothing about meaning (synonyms score 0), which is what the real model is for.
 */
export class FakeEmbedder implements EmbeddingProvider {
  readonly name = 'fake';
  readonly model: string;
  /** Every batch it was asked to embed, for tests that count what was re-embedded. */
  readonly calls: string[][] = [];

  constructor(
    private readonly dims = 256,
    private readonly available = true,
  ) {
    this.model = `fake-${dims}`;
  }

  async isAvailable(): Promise<boolean> {
    return this.available;
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    this.calls.push(texts);
    return texts.map((text) => {
      const vector = new Float32Array(this.dims);
      const words = tokenize(text);
      const features = [...words, ...words.slice(1).map((w, i) => `${words[i]} ${w}`)];
      for (const feature of features) {
        const slot = Number.parseInt(contentHash(feature).slice(0, 8), 16) % this.dims;
        vector[slot] = (vector[slot] as number) + 1;
      }
      return normalize(vector);
    });
  }
}
