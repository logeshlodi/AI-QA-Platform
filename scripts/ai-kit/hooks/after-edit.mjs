#!/usr/bin/env node
// PostToolUse hook for file edits: formats the file with Prettier and applies ESLint's safe fixes, so
// what an assistant writes already matches the house style. Always exits 0; lint errors that need a
// person are left for `pnpm lint` to report.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readEvent, toolInput } from './common.mjs';

const event = readEvent();
const input = toolInput(event);
const file = input.file_path ?? input.filePath ?? input.path;
const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
if (typeof file === 'string' && fs.existsSync(file)) {
  const rel = path.relative(root, path.resolve(root, file));
  const inRepo = rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  const skip =
    /(^|[\\/])(node_modules|dist|\.aiqa|review-output|reports)[\\/]/.test(rel) ||
    /\.(png|jpe?g|gif|zip|lock)$/i.test(rel);
  if (inRepo && !skip) {
    // Node runs each tool's own entry point: no shell, so a folder with spaces in its path works on Windows.
    const ENTRY = { prettier: 'prettier/bin/prettier.cjs', eslint: 'eslint/bin/eslint.js' };
    const run = (n, args) => {
      const entry = path.join(root, 'node_modules', ENTRY[n]);
      return (
        fs.existsSync(entry) &&
        spawnSync(process.execPath, [entry, ...args], { cwd: root, stdio: 'ignore', timeout: 25_000 })
      );
    };
    run('prettier', ['--write', '--ignore-unknown', rel]);
    if (/\.(m?[jt]sx?|cjs)$/.test(rel)) run('eslint', ['--fix', '--no-warn-ignored', rel]);
  }
}
process.exit(0);
