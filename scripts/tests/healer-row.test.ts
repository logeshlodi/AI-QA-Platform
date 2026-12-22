// Unit tests for healer-row.mjs, which fills the healing row of the comparison table.
import { describe, expect, it } from 'vitest';
import { fillHealRow, healCell } from '../healer-row.mjs';

const DOC = `Both sides ran on 23 Nov on the Windows laptop: ours on \`qwen3:8b\` on CPU with thinking off (and
\`qwen2.5-coder:7b\` for the spec), Playwright's in Claude Code. The healing task on Playwright's side is
still to run.

| Task | Playwright's agent (Claude Code) | Ours (\`qwen3:8b\`, CPU) |
| ---- | -------------------------------- | ------------------------ |
| Plan | PASS: 23 scenarios               | PASS: 3 scenarios        |
| Heal | not run yet                      | PASS: the heal-review gate spec |
`;

describe('healCell', () => {
  it('says PASS with the time when every check held', () => {
    expect(healCell({ passed: true, runsOk: true, locatorChanged: true, assertionsTouched: [] }, 6.5)).toBe(
      'PASS: 3 runs in a row, locator replaced, no assertion changed, 6.5 min',
    );
  });

  it('names each check that failed', () => {
    expect(
      healCell({
        passed: false,
        runsOk: true,
        locatorChanged: true,
        assertionsTouched: ['expect(x).toBeVisible()'],
      }),
    ).toBe('FAIL: assertions changed (1)');
    expect(healCell({ passed: false, runsOk: false, locatorChanged: false, assertionsTouched: [] }, 3)).toBe(
      'FAIL: does not pass 3 runs, broken locator still there, 3 min',
    );
  });
});

describe('fillHealRow', () => {
  it("fills Playwright's cell of the Heal row and says when it ran, changing nothing else", () => {
    const out = fillHealRow(DOC, 'PASS: 3 runs in a row', '2026-12-21');
    expect(out).toContain('| Heal | PASS: 3 runs in a row | PASS: the heal-review gate spec |');
    expect(out).toContain(
      "Playwright's in Claude Code. The healing task on Playwright's side ran on 2026-12-21.\n",
    );
    expect(out).not.toContain('still to run');
    expect(out.split('\n').filter((l) => l.startsWith('| Plan'))).toEqual([
      '| Plan | PASS: 23 scenarios               | PASS: 3 scenarios        |',
    ]);
  });

  it('refuses a document with no Heal row', () => {
    expect(() => fillHealRow('# Nothing here', 'x')).toThrow(/No "\| Heal \|" row/);
  });

  it('works on the real document', async () => {
    const fs = await import('node:fs');
    const doc = fs.readFileSync('docs/agents-vs-playwright.md', 'utf8');
    expect(fillHealRow(doc, 'PASS', '2026-12-21')).toMatch(/\| Heal \| PASS \|/);
  });
});
