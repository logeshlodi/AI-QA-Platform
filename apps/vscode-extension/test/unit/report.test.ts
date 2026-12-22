// Unit tests for what the extension's commands show.
import { describe, expect, it } from 'vitest';
import { code, lastFailedRun, patchStillApplies, proposalLabel, triageMarkdown } from '../../src/report';

describe('what the commands show', () => {
  it('triage picks the newest run with a failure, not the newest run', () => {
    const runs = [
      { runId: 'r3', suite: 'ui', startedAt: '3', failed: 0 },
      { runId: 'r2', suite: 'ui', startedAt: '2', failed: 2 },
      { runId: 'r1', suite: 'ui', startedAt: '1', failed: 1 },
    ];
    expect(lastFailedRun(runs)?.runId).toBe('r2');
    expect(lastFailedRun([runs[0]!])).toBeUndefined();
  });

  it('text from the run sits in code spans, where markup and links cannot act', () => {
    expect(code('[click](https://evil.example)')).toBe('` [click](https://evil.example) `');
    expect(code('a `b` c')).toBe('`` a `b` c ``');
    expect(code('two\nlines')).toBe('` two lines `');
    const md = triageMarkdown(
      { runId: 'r2', suite: 'ui', startedAt: '2026-12-18T09:00:00Z', failed: 1 },
      'off',
      [
        {
          testId: 't',
          title: '<img src=x onerror=alert(1)>',
          label: 'flaky',
          confidence: 'medium',
          evidence: ['retry passed'],
          nextStep: 'Quarantine it.',
        },
      ],
    );
    expect(md).toContain('Model: off (rules only)');
    expect(md).toContain('## ` <img src=x onerror=alert(1)> `');
    expect(md).toContain('- Verdict: **flaky**, medium confidence');
    expect(md).toContain('- Evidence: ` retry passed `');
  });

  it('a heal is offered with its file and line, or with why there is no patch', () => {
    const patch = {
      locatorKey: 'k',
      file: 'src/pages/a.ts',
      line: 3,
      before: 'x',
      after: "  this.page.getByRole('button')",
    };
    expect(
      proposalLabel({
        locatorKey: 'k',
        testId: 't',
        healedAt: '',
        strategy: 'role',
        score: 0.9,
        status: 'ready',
        patch,
      }),
    ).toEqual({
      label: 'k',
      description: 'src/pages/a.ts:3',
      detail: "role, score 0.90: this.page.getByRole('button')",
    });
    expect(
      proposalLabel({
        locatorKey: 'k',
        testId: 't',
        healedAt: '',
        strategy: 'role',
        score: 0.9,
        status: 'refused',
        reason: 'twice',
      }).detail,
    ).toBe('twice');
    expect(patchStillApplies('  a\r', '  a')).toBe(true);
    expect(patchStillApplies('  b', '  a')).toBe(false);
    expect(patchStillApplies(undefined, '  a')).toBe(false);
  });
});
