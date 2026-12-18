/**
 * Reads the repository's .env file into process.env for the command-line tools (`pnpm aiqa`,
 * `pnpm agents:compare`), so a setting written once in .env applies to every command.
 */
import fs from 'node:fs';
import path from 'node:path';

/** The .env at the repository root, for a file in `packages/<name>/src`. */
export function repoEnvFile(srcDir: string): string {
  return path.resolve(srcDir, '..', '..', '..', '.env');
}

/**
 * Loads `file` into process.env when it exists, and says whether it did. A variable already set in
 * the shell or by a pipeline keeps its value, because Node's loader never overwrites one: so
 * `$env:AI_ENABLED="false"` still turns AI off for one run, and CI sets everything itself.
 */
export function loadEnvFileIfPresent(file: string): boolean {
  if (!fs.existsSync(file)) return false;
  process.loadEnvFile(file);
  return true;
}
