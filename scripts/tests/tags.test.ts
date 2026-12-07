import fs from 'node:fs';
import path from 'node:path';
import { ALL_TAGS, scanSpec } from '@aiqa/shared';
import { describe, expect, it } from 'vitest';

// Every tag a spec uses is in the taxonomy (packages/shared/src/tags.ts), every requirement it names
// is in requirements.json, every --grep in a package script asks for a real tag, and the shop's
// journeys and smoke specs say which level they are.

const ROOT = path.resolve(__dirname, '..', '..');
const SKIP = new Set([
  'node_modules',
  'dist',
  '.next',
  'playwright-report',
  'test-results',
  'allure-results',
  'target',
]);
function specs(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) specs(p, out);
    else if (/\.(spec|setup)\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}
const files = ['packages', 'apps'].flatMap((d) => specs(path.join(ROOT, d)));
const catalogue = new Set(
  (
    JSON.parse(fs.readFileSync(path.join(ROOT, 'requirements.json'), 'utf8')) as {
      requirements: { id: string }[];
    }
  ).requirements.map((r) => r.id),
);
const rel = (f: string) => path.relative(ROOT, f).replaceAll('\\', '/');

describe('tags and traceability', () => {
  it('finds the specs', () => expect(files.length).toBeGreaterThan(100));

  it('every tag a spec uses is in the taxonomy', () => {
    const unknown = files.flatMap((f) =>
      scanSpec(fs.readFileSync(f, 'utf8'))
        .tags.filter((t) => !ALL_TAGS.has(t))
        .map((t) => `${rel(f)}: ${t}`),
    );
    expect(unknown).toEqual([]);
  });

  it('every requirement a spec names is in requirements.json', () => {
    const unknown = files.flatMap((f) =>
      scanSpec(fs.readFileSync(f, 'utf8'))
        .requirements.filter((r) => !catalogue.has(r))
        .map((r) => `${rel(f)}: ${r}`),
    );
    expect(unknown).toEqual([]);
  });

  it('every --grep in a package script asks for a tag that exists', () => {
    const pkgs = [
      path.join(ROOT, 'package.json'),
      ...['packages', 'apps'].flatMap((d) =>
        fs.readdirSync(path.join(ROOT, d)).map((p) => path.join(ROOT, d, p, 'package.json')),
      ),
    ].filter(fs.existsSync);
    const bad = pkgs.flatMap((p) =>
      Object.entries(
        (JSON.parse(fs.readFileSync(p, 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {},
      ).flatMap(([name, cmd]) =>
        [...cmd.matchAll(/--grep(?:-invert)?[ =]"?(@[a-z][a-z0-9-]*)/g)]
          .filter(([, t]) => !ALL_TAGS.has(t!))
          .map(([, t]) => `${rel(p)} ${name}: ${t}`),
      ),
    );
    expect(bad).toEqual([]);
  });

  it("the shop's journeys and smoke specs carry a level and an owning team", () => {
    const shop = files.filter((f) => /playwright-framework\/tests\/(journeys|smoke)\//.test(rel(f)));
    expect(shop.length).toBeGreaterThan(2);
    for (const f of shop) {
      const { tags } = scanSpec(fs.readFileSync(f, 'utf8'));
      expect(
        tags.some((t) => ['@smoke', '@critical', '@regression'].includes(t)),
        rel(f),
      ).toBe(true);
      expect(
        tags.some((t) => t.startsWith('@team-')),
        rel(f),
      ).toBe(true);
    }
  });
});
