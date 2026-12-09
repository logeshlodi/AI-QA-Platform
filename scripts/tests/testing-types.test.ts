import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/testing-types.md is the list of every kind of testing in the repository. This test keeps it
// honest: a type marked running must point at files that exist and at CI jobs that exist. With
// AIQA_TESTING_TYPES_STRICT=1 (the Phase 9 gate) a planned row fails too.

const ROOT = path.resolve(__dirname, '..', '..');
const STRICT = process.env.AIQA_TESTING_TYPES_STRICT === '1';

export interface TypeRow {
  type: string;
  examples: string[];
  ci: string;
  status: string;
}

/** The table rows of the document: every `| … |` line that is not a header or a divider. */
export function parseRows(markdown: string): TypeRow[] {
  return markdown
    .split('\n')
    .filter((line) => /^\| [^-]/.test(line) && !line.startsWith('| Type '))
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .map(([, type = '', example = '', ci = '', status = '']) => ({
      type,
      examples: [...example.matchAll(/`([^`]+)`/g)].map((m) => m[1]!),
      ci,
      status,
    }));
}

/** What is wrong with one CI reference, or undefined when it names a real job or Jenkinsfile. */
export function checkCi(reference: string, root = ROOT): string | undefined {
  if (reference.startsWith('on demand:')) return undefined;
  for (const raw of [...reference.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)) {
    const jenkins = /^jenkins:(.+)$/.exec(raw);
    if (jenkins) {
      if (!fs.existsSync(path.join(root, 'infrastructure', 'jenkins', jenkins[1]!)))
        return `${raw}: no such Jenkinsfile in infrastructure/jenkins`;
      continue;
    }
    const github = /^([\w-]+\.yml)#([\w-]+)$/.exec(raw);
    if (!github) return `${raw}: expected <workflow>.yml#<job> or jenkins:<file>`;
    const file = path.join(root, '.github', 'workflows', github[1]!);
    if (!fs.existsSync(file)) return `${raw}: no workflow ${github[1]}`;
    // Jobs are the two-space-indented keys under `jobs:`.
    const jobs = fs.readFileSync(file, 'utf8').split(/^jobs:\s*$/m)[1] ?? '';
    if (!new RegExp(`^  ${github[2]}:\\s*$`, 'm').test(jobs))
      return `${raw}: no job ${github[2]} in ${github[1]}`;
  }
  return reference.includes('`') ? undefined : 'no CI job named';
}

const rows = parseRows(fs.readFileSync(path.join(ROOT, 'docs', 'testing-types.md'), 'utf8'));

describe('docs/testing-types.md: every testing type has a running example', () => {
  it('lists the types once each, every one running or planned', () => {
    expect(rows.length).toBeGreaterThan(50);
    const names = rows.map((r) => r.type);
    expect(
      names.filter((n, i) => names.indexOf(n) !== i),
      'types listed twice',
    ).toEqual([]);
    for (const row of rows) expect(['running', 'planned'], row.type).toContain(row.status);
  });

  it.each(rows.filter((r) => r.status === 'running').map((r) => [r.type, r] as const))(
    '%s: its example exists and CI runs it',
    (_name, row) => {
      expect(row.examples.length, 'an example path').toBeGreaterThan(0);
      for (const example of row.examples) expect(fs.existsSync(path.join(ROOT, example)), example).toBe(true);
      expect(checkCi(row.ci)).toBeUndefined();
    },
  );

  it(STRICT ? 'has no planned type left (Phase 9 gate)' : 'counts the planned types', () => {
    const planned = rows.filter((r) => r.status === 'planned').map((r) => r.type);
    if (STRICT) expect(planned).toEqual([]);
    else expect(planned.length).toBeGreaterThanOrEqual(0);
  });
});

describe('the matrix reader', () => {
  it('reads backticked paths and skips headers and dividers', () => {
    const md = [
      '| Type | Example | CI | Status |',
      '| --- | --- | --- | --- |',
      '| Unit | `a`, `b` | `ci.yml#quality` | running |',
    ].join('\n');
    expect(parseRows(md)).toEqual([
      { type: 'Unit', examples: ['a', 'b'], ci: '`ci.yml#quality`', status: 'running' },
    ]);
  });

  it('names a missing job, a missing workflow and a bad reference', () => {
    expect(checkCi('`ci.yml#no-such-job`')).toMatch(/no job no-such-job/);
    expect(checkCi('`nope.yml#x`')).toMatch(/no workflow/);
    expect(checkCi('`ci.yml`')).toMatch(/expected/);
    expect(checkCi('`jenkins:Jenkinsfile.nope`')).toMatch(/no such Jenkinsfile/);
    expect(checkCi('')).toBe('no CI job named');
    expect(checkCi('on demand: `pnpm stack:up`')).toBeUndefined();
  });
});
