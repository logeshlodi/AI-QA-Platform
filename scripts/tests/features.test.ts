// Checks that every feature in docs/features.md has a stability label.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..', '..');

describe('docs/features.md: a stability label on every feature', () => {
  const rows = fs
    .readFileSync(path.join(ROOT, 'docs', 'features.md'), 'utf8')
    .split('\n')
    .filter((l) => /^\| [^-]/.test(l) && !l.startsWith('| Feature'))
    .map((l) => l.split('|').map((c) => c.trim()));

  it('every row is stable, beta or experimental', () => {
    expect(rows.length).toBeGreaterThan(20);
    for (const row of rows) expect(['stable', 'beta', 'experimental'], row[1]).toContain(row[3]);
  });

  it('every workspace package is in the table', () => {
    const named = new Set(rows.map((r) => r[2]!.replaceAll('`', '')));
    const packages = ['packages', 'apps'].flatMap((dir) =>
      fs
        .readdirSync(path.join(ROOT, dir))
        .filter((d) => fs.existsSync(path.join(ROOT, dir, d, 'package.json')))
        .map(
          (d) => JSON.parse(fs.readFileSync(path.join(ROOT, dir, d, 'package.json'), 'utf8')).name as string,
        ),
    );
    expect(packages.filter((p) => !named.has(p))).toEqual([]);
  });
});
