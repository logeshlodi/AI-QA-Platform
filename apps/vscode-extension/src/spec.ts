import fs from 'node:fs';
import path from 'node:path';

/**
 * Which test the cursor is in, and how Playwright runs it. No VS Code API here, so the rules are
 * unit-tested without an editor.
 */

/** A line that declares a test or a group: test(, test.only(, test.describe(, test.describe.serial(, it(. */
const DECLARATION =
  /^\s*(?:test|it)(?:\.(?:only|skip|fixme|fail|slow|describe)(?:\.(?:only|skip|serial|parallel|fixme))?)?\s*\(/;

/**
 * The 1-based line of the nearest test (or describe) declared at or above the cursor, which is what
 * Playwright's `file:line` selects; undefined when the cursor is above every test (run the file).
 */
export function testLineAt(text: string, cursorLine: number): number | undefined {
  const lines = text.split(/\r?\n/);
  for (let i = Math.min(cursorLine, lines.length - 1); i >= 0; i--)
    if (DECLARATION.test(lines[i]!)) return i + 1;
  return undefined;
}

const CONFIGS = [
  'playwright.config.ts',
  'playwright.config.mts',
  'playwright.config.js',
  'playwright.config.mjs',
];

/** The folder of the playwright.config nearest the file, never above the workspace folder. */
export function configDirFor(
  file: string,
  workspace: string,
  exists: (p: string) => boolean = fs.existsSync,
): string | undefined {
  const root = path.resolve(workspace);
  for (let dir = path.dirname(path.resolve(file)); ; dir = path.dirname(dir)) {
    if (CONFIGS.some((c) => exists(path.join(dir, c)))) return dir;
    if (dir === root || path.dirname(dir) === dir || !dir.startsWith(root)) return undefined;
  }
}

/** Characters a path may hold here: anything else would need shell quoting we would rather not guess. */
const SAFE_PATH = /^[\w./@+-]+$/;

export interface TestRun {
  cwd: string;
  commandLine: string;
}

/** The terminal command that runs the test at the cursor, or the reason there is none. */
export function testRunFor(
  file: string,
  text: string,
  cursorLine: number,
  workspace: string,
  command: string,
  exists: (p: string) => boolean = fs.existsSync,
): TestRun | { problem: string } {
  const cwd = configDirFor(file, workspace, exists);
  if (!cwd) return { problem: 'No playwright.config file was found in this folder or above it.' };
  const rel = path.relative(cwd, file).split(path.sep).join('/');
  if (!SAFE_PATH.test(rel))
    return {
      problem: `The path ${rel} has characters the terminal would need quoted; run it from the Testing view.`,
    };
  const line = testLineAt(text, cursorLine);
  const target = line ? `${rel}:${line}` : rel;
  return { cwd, commandLine: `${command.trim()} ${target}` };
}
