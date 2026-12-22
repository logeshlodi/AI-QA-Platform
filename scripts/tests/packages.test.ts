// Unit tests for release/packages.mjs, which prepares the framework packages for GitHub Packages.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PUBLIC_PACKAGES,
  consumerManifest,
  defaultScope,
  packageClosure,
  publishedManifest,
  readCatalog,
  renameImports,
  // @ts-expect-error -- a plain ESM script with no type declarations
} from '../release/packages.mjs';

const ROOT = path.resolve(__dirname, '..', '..');

describe('framework packages for GitHub Packages', () => {
  it('publishes the public packages with every workspace package they use, dependencies first', () => {
    const order: string[] = packageClosure();
    for (const name of PUBLIC_PACKAGES) expect(order).toContain(name);
    for (const name of order) {
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', name, 'package.json'), 'utf8'));
      for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }).filter((d) =>
        d.startsWith('@aiqa/'),
      ))
        expect(order.indexOf(dep.slice(6)), `${dep} before ${name}`).toBeLessThan(order.indexOf(name));
    }
  });

  it('stops on a dependency cycle', () => {
    const read = (name: string) =>
      ({
        a: { dependencies: { '@aiqa/b': 'workspace:*' } },
        b: { dependencies: { '@aiqa/a': 'workspace:*' } },
      })[name];
    expect(() => packageClosure(['a'], read)).toThrow(/cycle: a -> b -> a/);
  });

  it('reads the catalog of pinned versions', () => {
    const catalog = readCatalog(
      "packages:\n  - packages/*\ncatalog:\n  # comment\n  '@playwright/test': 1.66.0\n  zod: 4.6.7\n\nonlyBuilt:\n  x: 1\n",
    );
    expect(catalog).toEqual({ '@playwright/test': '1.66.0', zod: '4.6.7' });
    const real = readCatalog(fs.readFileSync(path.join(ROOT, 'pnpm-workspace.yaml'), 'utf8'));
    expect(real['@playwright/test']).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('turns a workspace manifest into a published one: scope, ranges, compiled entry points', () => {
    const published = publishedManifest(
      {
        name: '@aiqa/doc-compare',
        version: '1.2.0',
        private: true,
        main: './src/index.ts',
        exports: { '.': './src/index.ts', './playwright': './src/playwright.ts' },
        scripts: { test: 'vitest' },
        dependencies: {
          '@aiqa/shared': 'workspace:*',
          zod: 'catalog:',
          pngjs: '^7.0.0',
          '@playwright/test': 'catalog:',
        },
        devDependencies: { vitest: 'catalog:' },
      },
      {
        scope: '@logeshlodi',
        catalog: { zod: '4.6.7', '@playwright/test': '1.66.0' },
        versions: { shared: '1.2.0', 'doc-compare': '1.2.0' },
        repository: 'https://github.com/logeshlodi/AI-QA-Platform',
      },
    );
    expect(published).toMatchObject({
      name: '@logeshlodi/doc-compare',
      version: '1.2.0',
      main: './dist/index.js',
      types: './dist/index.d.ts',
      exports: {
        '.': { types: './dist/index.d.ts', default: './dist/index.js' },
        './playwright': { types: './dist/playwright.d.ts', default: './dist/playwright.js' },
      },
      files: ['dist'],
      dependencies: { '@logeshlodi/shared': '^1.2.0', zod: '4.6.7', pngjs: '^7.0.0' },
      // One copy of the test runner: the consumer's own.
      peerDependencies: { '@playwright/test': '^1.66.0' },
      publishConfig: { registry: 'https://npm.pkg.github.com' },
      repository: { directory: 'packages/doc-compare' },
    });
    expect(published).not.toHaveProperty('private');
    expect(published).not.toHaveProperty('scripts');
    expect(published).not.toHaveProperty('devDependencies');
  });

  it('refuses a dependency it cannot turn into a range', () => {
    const options = { scope: '@x', catalog: {}, versions: {}, repository: 'https://github.com/x/y' };
    expect(() =>
      publishedManifest(
        { name: '@aiqa/a', version: '1.0.0', dependencies: { '@aiqa/b': 'workspace:*' } },
        options,
      ),
    ).toThrow(/not published/);
    expect(() =>
      publishedManifest({ name: '@aiqa/a', version: '1.0.0', dependencies: { zod: 'catalog:' } }, options),
    ).toThrow(/not in the catalog/);
  });

  it('renames imports of published packages only, in code and declarations', () => {
    const names = ['shared', 'ai-engine'];
    expect(
      renameImports(
        `require("@aiqa/shared"); import x from '@aiqa/ai-engine/x'; require("@aiqa/cli");`,
        names,
        '@acme',
      ),
    ).toBe(`require("@acme/shared"); import x from '@acme/ai-engine/x'; require("@aiqa/cli");`);
    expect(renameImports('// @aiqa/shared: the comment stays', names, '@acme')).toBe(
      '// @aiqa/shared: the comment stays',
    );
  });

  it("points the consumer's packages, and the ones they pull in, at the local tarballs", () => {
    const manifest = consumerManifest(
      { name: 'c', dependencies: { '@logeshlodi/shared': '^1.0.0', '@playwright/test': '1.66.0' } },
      ['/t/logeshlodi-shared-1.0.0.tgz', '/t/logeshlodi-ai-engine-1.0.0.tgz'],
      '@logeshlodi',
    );
    expect(manifest.dependencies).toEqual({
      '@logeshlodi/shared': 'file:/t/logeshlodi-shared-1.0.0.tgz',
      '@playwright/test': '1.66.0',
    });
    expect(manifest.overrides).toEqual({
      '@logeshlodi/shared': 'file:/t/logeshlodi-shared-1.0.0.tgz',
      '@logeshlodi/ai-engine': 'file:/t/logeshlodi-ai-engine-1.0.0.tgz',
    });
  });

  it('reads a scope as text, never as a pattern', () => {
    const manifest = consumerManifest(
      { name: 'c', dependencies: {} },
      ['/t/a.b-shared-1.0.0.tgz', '/t/aXb-shared-1.0.0.tgz', '/t/a.b-ai-engine-2.0.0-beta.1.tgz'],
      '@a.b',
    );
    expect(manifest.overrides).toEqual({
      '@a.b/shared': 'file:/t/a.b-shared-1.0.0.tgz',
      '@a.b/ai-engine': 'file:/t/a.b-ai-engine-2.0.0-beta.1.tgz',
    });
  });

  it("scopes the packages to the repository's owner, in lower case", () => {
    expect(defaultScope({ GITHUB_REPOSITORY_OWNER: 'LogeshLodi' })).toBe('@logeshlodi');
    expect(defaultScope({ AIQA_PACKAGE_SCOPE: '@acme' })).toBe('@acme');
    expect(defaultScope({})).toBe('@logeshlodi');
  });
});
