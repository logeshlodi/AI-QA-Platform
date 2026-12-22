// Unit tests for the case study figures, checked against the measured values.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { END, START, countFigures, render, withFigures, type Measured } from '../case-study/figures';

const ROOT = path.resolve(__dirname, '..', '..');
const measured = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'scripts', 'case-study', 'measured.json'), 'utf8'),
) as Measured;

describe('case study figures', () => {
  it('counts the platform from a file list and the CI jobs from ci.yml', () => {
    const files = [
      'packages/a/package.json',
      'packages/a/src/x.test.ts',
      'packages/a/src/nested/package.json',
      'apps/web/package.json',
      'tests/login.spec.ts',
      'docs/adr/0001-one.md',
      'docs/adr/README.md',
      'docs/learning/01-start.md',
      'docs/learning/README.md',
      '.github/workflows/ci.yml',
    ];
    const ci = 'on: push\njobs:\n  quality:\n    steps: []\n  docs:\n    needs: quality\n';
    const f = countFigures(files, ci);
    expect(f).toMatchObject({
      packages: 1,
      apps: 1,
      specs: 1,
      unitTestFiles: 1,
      adrs: 1,
      guides: 1,
      workflows: 1,
      ciJobs: 2,
    });
    expect(f.triage.cases).toBeGreaterThan(0);
    expect(f.triage.right).toBeLessThanOrEqual(f.triage.decided);
  });

  it('cites a docs/STATUS.md section for every laptop figure', () => {
    const headings = fs
      .readFileSync(path.join(ROOT, 'docs', 'STATUS.md'), 'utf8')
      .split('\n')
      .filter((l) => l.startsWith('## '))
      .map((l) => l.slice(3));
    for (const row of measured.measured)
      expect(
        headings.some((h) => h.startsWith(row.source)),
        row.source,
      ).toBe(true);
  });

  it('writes the figures between the markers and leaves the rest of the page alone', () => {
    const figures = render(countFigures([], 'jobs:\n'), {
      measured: [{ what: 'a | b', result: 'ok', model: 'none', when: 'today', source: 's' }],
      pending: [
        { what: 'heal', run: 'pnpm heal' },
        { what: 'kpis', run: 'the KPI page' },
      ],
    });
    expect(figures).toContain('| a \\| b | ok | none | today |');
    expect(figures).toContain('| heal | `pnpm heal` |');
    expect(figures).toContain('| kpis | the KPI page |');
    const page = withFigures(`# Title\n\n${START}\nold\n${END}\n\nAfter.\n`, 'new');
    expect(page).toBe(`# Title\n\n${START}\n\nnew\n\n${END}\n\nAfter.\n`);
    expect(() => withFigures('# No markers\n', 'new')).toThrow(/needs the lines/);
  });
});
