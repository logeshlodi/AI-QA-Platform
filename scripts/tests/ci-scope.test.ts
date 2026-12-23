// Unit tests for ci-scope.mjs: which changes may skip the suites in CI, and that every suite asks.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { needsFullRun } from '../ci-scope.mjs';

describe('needsFullRun', () => {
  it('is false for documentation pages alone', () => {
    expect(
      needsFullRun([
        'docs/faq.md',
        'docs/learning/glossary.md',
        'README.md',
        '.changeset/a.md',
        'packages/cli/README.md',
      ]),
    ).toBe(false);
  });
  it.each([
    ['one code file among pages', ['docs/faq.md', 'apps/web/src/lib/data.ts']],
    ['a sample or example that tests read', ['docs/examples/sort-products.feature']],
    ['a sample written in Markdown', ['docs/samples/report.md']],
    ['a template README, copied into new projects', ['packages/templates/files/ui/README.md']],
    ['a prompt written in Markdown', ['ai-kit/prompts/review-code.md']],
    ['a workflow', ['.github/workflows/ci.yml']],
    ['nothing known', []],
  ])('is true for %s', (_name, files) => expect(needsFullRun(files)).toBe(true));
});

describe('ci.yml', () => {
  it('every job after the quality job checks the scope, except the docs build', () => {
    const file = path.resolve(__dirname, '..', '..', '.github', 'workflows', 'ci.yml');
    const { jobs } = parse(fs.readFileSync(file, 'utf8')) as {
      jobs: Record<string, { needs?: string | string[]; if?: string }>;
    };
    const unscoped = Object.entries(jobs)
      .filter(
        ([, job]) => job.needs === 'quality' && !job.if?.includes("needs.quality.outputs.code == 'true'"),
      )
      .map(([name]) => name);
    expect(unscoped).toEqual(['docs']);
  });
});
