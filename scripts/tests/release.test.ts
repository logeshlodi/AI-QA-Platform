// Unit tests for release/changelog.mjs: release notes built from changesets.
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain ESM script with no type declarations
import { changelogSection, parseChangeset, prependSection, sectionOf } from '../release/changelog.mjs';

describe('release notes from changesets', () => {
  it('reads the largest bump a changeset asks for, and its summary', () => {
    expect(
      parseChangeset("---\n'@aiqa/shared': patch\n'@aiqa/cli': minor\n---\n\nQuarantine for flaky tests.\n"),
    ).toEqual({
      bump: 'minor',
      summary: 'Quarantine for flaky tests.',
    });
    expect(() => parseChangeset('no front matter')).toThrow(/front matter/);
    expect(() => parseChangeset('---\n\n---\nx')).toThrow(/names at least one package/);
  });

  it('groups summaries by bump, biggest first, continuation lines indented', () => {
    const section = changelogSection('1.1.0', '2026-12-02', [
      { bump: 'patch', summary: 'Fix A.' },
      { bump: 'minor', summary: 'Feature B.\nMore about B.' },
    ]);
    expect(section).toBe(
      [
        '## 1.1.0 (2026-12-02)',
        '',
        '### Features',
        '',
        '- Feature B.',
        '  More about B.',
        '',
        '### Fixes',
        '',
        '- Fix A.',
        '',
      ].join('\n'),
    );
  });

  it('prepends newest first and reads one version back without its heading', () => {
    let log = prependSection('# Changelog\n', '## 1.0.0 (2026-12-02)\n\n- First.\n');
    log = prependSection(log, '## 1.1.0 (2026-12-09)\n\n- Second.\n');
    expect(log).toBe(
      '# Changelog\n\n## 1.1.0 (2026-12-09)\n\n- Second.\n\n## 1.0.0 (2026-12-02)\n\n- First.\n',
    );
    expect(sectionOf(log, '1.0.0')).toBe('- First.');
    expect(sectionOf(log, '1.1.0')).toBe('- Second.');
    expect(sectionOf(log, '2.0.0')).toBeUndefined();
  });
});
