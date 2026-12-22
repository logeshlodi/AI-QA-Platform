// Unit tests for the keyword-driven style's reader (styles/login/keywords/keywords.ts): a keyword
// file becomes named tests of steps, and a mistake in the file is reported with its line.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseKeywordFile } from '../styles/login/keywords/keywords';

describe('keyword file reader', () => {
  it('reads the committed login keywords as two named tests', () => {
    const text = fs.readFileSync(
      path.join(__dirname, '..', 'styles', 'login', 'keywords', 'login.keywords.tsv'),
      'utf8',
    );
    const tests = parseKeywordFile(text);
    expect(tests.map((t) => t.name)).toEqual([
      'a standard user signs in and sees the products',
      'a locked-out user is told why',
    ]);
    expect(tests[1]!.steps).toEqual([
      { keyword: 'Open the login page', argument: '', line: 9 },
      { keyword: 'Sign in as', argument: 'locked_out_user', line: 10 },
      { keyword: 'The error says', argument: 'Sorry, this user has been locked out.', line: 11 },
    ]);
  });

  it('skips comments and blank lines, and reads Windows line endings', () => {
    const tests = parseKeywordFile('# a comment\r\n\r\nTest\tone\r\nOpen the login page\r\n');
    expect(tests).toEqual([
      { name: 'one', steps: [{ keyword: 'Open the login page', argument: '', line: 4 }] },
    ]);
  });

  it('names the line of an unknown keyword', () => {
    expect(() => parseKeywordFile('Test\tone\nSign im as\tstandard_user')).toThrow(
      'line 2: "Sign im as" is not a known keyword',
    );
  });

  it('refuses a keyword before the first test', () => {
    expect(() => parseKeywordFile('Open the login page')).toThrow(
      'line 1: a keyword before the first "Test" line',
    );
  });
});
