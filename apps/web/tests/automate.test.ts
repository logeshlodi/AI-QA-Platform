import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { automateCommand, MAX_SHOWN, pasteFileName, readPaste } from '../src/lib/automate';

// The paste box's reader (Phase 11, Sprint A4), run on the example test cases the docs ship with, so
// the page and `aiqa automate` read the same file the same way.
const EXAMPLES = path.resolve(__dirname, '..', '..', '..', 'docs', 'examples', 'testcases');
const example = (name: string) => fs.readFileSync(path.join(EXAMPLES, name), 'utf8');

describe('readPaste', () => {
  it('reads manual steps back, with the file name and command that take them on', () => {
    const result = readPaste({ text: example('add-to-cart.md'), format: 'auto' });
    expect(result.state).toBe('read');
    if (result.state !== 'read') return;
    expect(result.total).toBe(1);
    const [tc] = result.cases;
    expect(tc?.id).toBe('SD-101');
    expect(tc?.steps).toHaveLength(4);
    expect(tc?.steps[1]?.expected).toEqual(['the cart badge shows 1']);
    expect(result.fileName).toBe('SD-101.txt');
    expect(result.command).toBe('pnpm aiqa automate .aiqa/testcases/SD-101.txt --generate --run');
  });

  it('reads a TestRail export and keeps the chosen format in the command', () => {
    const result = readPaste({ text: example('testrail-login.csv'), format: 'testrail' });
    expect(result.state).toBe('read');
    if (result.state !== 'read') return;
    expect(result.cases[0]?.id).toBe('C101');
    expect(result.fileName).toBe('C101.csv');
    expect(result.command).toContain('--format testrail --generate --run');
  });

  it('says what to change when the box is empty or has no steps', () => {
    expect(readPaste({ text: '   ', format: 'auto' })).toEqual({
      state: 'error',
      message: 'Paste a test case first: the box is empty.',
    });
    const none = readPaste({ text: 'Just a sentence about a login page.', format: 'auto' });
    expect(none.state).toBe('error');
    if (none.state === 'error') expect(none.message).toMatch(/No steps were found in paste/);
  });

  it('refuses a paste over the limit and falls back to auto for an unknown format', () => {
    const long = readPaste({ text: 'x'.repeat(200_001), format: 'auto' });
    expect(long).toEqual({ state: 'error', message: 'Paste at most 200000 characters at a time.' });
    const odd = readPaste({ text: example('add-to-cart.md'), format: 'word' });
    expect(odd.state).toBe('read');
    if (odd.state === 'read') expect(odd.command).not.toContain('--format');
  });

  it(`shows at most ${MAX_SHOWN} cases and counts the rest`, () => {
    const many = Array.from({ length: 25 }, (_, i) => `Title: Case ${i + 1}\n1. Open the page -> it loads`);
    const result = readPaste({ text: many.join('\n---\n'), format: 'plain' });
    expect(result.state).toBe('read');
    if (result.state !== 'read') return;
    expect(result.total).toBe(25);
    expect(result.cases).toHaveLength(MAX_SHOWN);
  });
});

describe('pasteFileName and automateCommand', () => {
  it('names the file by the reader it needs', () => {
    const feature = readPaste({
      text: 'Feature: Cart\n  Scenario: Add\n    Given I open the shop\n    Then the cart is empty',
      format: 'auto',
    });
    expect(feature.state === 'read' && feature.fileName).toMatch(/\.feature$/);
    expect(pasteFileName('', [])).toBe('test-case.txt');
    expect(automateCommand('a.feature', 'gherkin')).toBe(
      'pnpm aiqa automate .aiqa/testcases/a.feature --format gherkin --generate --run',
    );
  });
});
