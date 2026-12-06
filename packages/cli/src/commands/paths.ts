import path from 'node:path';

/**
 * A path the person (or an agent driving the CLI) gave, resolved under `base` and refused if it
 * leads outside it ("../../secrets", an absolute path elsewhere). Commands that read or write a file
 * named on the command line go through this.
 */
export function insideDir(base: string, given: string): string {
  const root = path.resolve(base);
  const resolved = path.resolve(root, given);
  if (resolved !== root && !resolved.startsWith(root + path.sep))
    throw new Error(`${given} is outside ${root}: give a path inside it`);
  return resolved;
}
