// Unit tests for coverage-badge.mjs: the line coverage read to one decimal and coloured by band.
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain ESM script with no type declarations
import { badgeColor, coverageBadge } from '../coverage-badge.mjs';

describe('coverage badge', () => {
  it('reads the line coverage, one decimal, coloured by band', () => {
    const summary = { total: { lines: { pct: 48.5 } } };
    expect(coverageBadge(summary)).toEqual({
      schemaVersion: 1,
      label: 'coverage',
      message: '48.5%',
      color: 'orange',
    });
  });

  it('colour bands', () => {
    expect([90, 80, 79.9, 65, 50, 35, 34.9].map(badgeColor)).toEqual([
      'brightgreen',
      'brightgreen',
      'green',
      'green',
      'yellow',
      'orange',
      'red',
    ]);
  });
});
