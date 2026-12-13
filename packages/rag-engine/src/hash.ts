import { createHash } from 'node:crypto';

/**
 * A short content hash: the first 16 hex characters of SHA-256. Collisions at that length are not a
 * concern for a few thousand chunks, and the index stays small. Used to tell an unchanged chunk or
 * document from a changed one, never for security.
 */
export function contentHash(...parts: string[]): string {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part).update('\u0000');
  return hash.digest('hex').slice(0, 16);
}
