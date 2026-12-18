// Checks that the command-line tools read .env without overriding what the shell already set.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnvFileIfPresent, repoEnvFile } from '../src';

const names = ['AIQA_ENV_FILE_TEST_A', 'AIQA_ENV_FILE_TEST_B'];

afterEach(() => {
  for (const name of names) delete process.env[name];
});

function writeEnv(text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-env-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, text);
  return file;
}

describe('loadEnvFileIfPresent', () => {
  it('reads the values in the file', () => {
    const file = writeEnv('AIQA_ENV_FILE_TEST_A=from-file\n');
    expect(loadEnvFileIfPresent(file)).toBe(true);
    expect(process.env.AIQA_ENV_FILE_TEST_A).toBe('from-file');
  });

  it('keeps a value the shell already set', () => {
    process.env.AIQA_ENV_FILE_TEST_A = 'from-shell';
    const file = writeEnv('AIQA_ENV_FILE_TEST_A=from-file\nAIQA_ENV_FILE_TEST_B=from-file\n');
    loadEnvFileIfPresent(file);
    expect(process.env.AIQA_ENV_FILE_TEST_A).toBe('from-shell');
    expect(process.env.AIQA_ENV_FILE_TEST_B).toBe('from-file');
  });

  it('does nothing when there is no file', () => {
    const missing = path.join(os.tmpdir(), 'aiqa-no-such-folder', '.env');
    expect(loadEnvFileIfPresent(missing)).toBe(false);
  });
});

describe('repoEnvFile', () => {
  it('points at the repository root from a package src folder', () => {
    const root = path.resolve('/repo');
    expect(repoEnvFile(path.join(root, 'packages', 'cli', 'src'))).toBe(path.join(root, '.env'));
  });
});
