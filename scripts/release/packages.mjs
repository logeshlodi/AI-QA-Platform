#!/usr/bin/env node
// The framework packages another team would use, built and published to GitHub Packages
// (docs/releasing.md, "Packages on GitHub Packages"):
//
//   node scripts/release/packages.mjs pack               build and pack every package into tarballs
//   node scripts/release/packages.mjs consumer <dir>     copy examples/package-consumer to <dir>, set to
//                                                        install those tarballs instead of the registry
//   node scripts/release/packages.mjs publish [--send]   publish them (a dry run unless --send)
//
// In the monorepo the packages are TypeScript source named @aiqa/*. Each published package is the
// same code compiled to CommonJS with its type declarations, named under the owner's scope
// (@logeshlodi/* unless --scope or AIQA_PACKAGE_SCOPE says otherwise), at the version Changesets keeps,
// with its workspace and catalog dependencies turned into version ranges. The workspace packages they
// use are published with them, so a consumer installs them from one registry.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORK = path.join(ROOT, '.aiqa', 'packages');
export const REGISTRY = 'https://npm.pkg.github.com';

/** The packages a consuming team installs; the workspace packages they use come with them. */
export const PUBLIC_PACKAGES = [
  'playwright-framework',
  'api-framework',
  'expect',
  'shared',
  'reporting-engine',
];

/** Shared with the consumer's own copy: two copies of Playwright's test runner in one run refuse to load. */
export const PEER_DEPENDENCIES = ['@playwright/test'];

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const manifest = (name) => readJson(path.join(ROOT, 'packages', name, 'package.json'));
const workspaceName = (dep) => (dep.startsWith('@aiqa/') ? dep.slice('@aiqa/'.length) : undefined);

/** Every package to publish: the public ones and the workspace packages they depend on, dependencies first. */
export function packageClosure(roots = PUBLIC_PACKAGES, read = manifest) {
  const order = [];
  const visit = (name, trail = []) => {
    if (order.includes(name)) return;
    if (trail.includes(name))
      throw new Error(`packages: a dependency cycle: ${[...trail, name].join(' -> ')}`);
    const pkg = read(name);
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) {
      const inner = workspaceName(dep);
      if (inner) visit(inner, [...trail, name]);
    }
    order.push(name);
  };
  for (const name of roots) visit(name);
  return order;
}

/** The catalog in pnpm-workspace.yaml: one `name: version` per line under `catalog:`. */
export function readCatalog(yamlText) {
  const catalog = {};
  let inside = false;
  for (const line of yamlText.split('\n')) {
    if (/^catalog:\s*$/.test(line)) {
      inside = true;
      continue;
    }
    if (inside && /^\S/.test(line)) break;
    const entry = inside && line.match(/^\s+'?([^'\s:#][^':]*)'?:\s*'?([^'\s#]+)'?/);
    if (entry) catalog[entry[1]] = entry[2];
  }
  return catalog;
}

const distPath = (sourcePath) => sourcePath.replace(/^\.\/src\//, './dist/').replace(/\.ts$/, '');

/** The published package.json, made from the workspace one. */
export function publishedManifest(pkg, { scope, catalog, versions, repository }) {
  const name = workspaceName(pkg.name);
  const rename = (deps = {}) =>
    Object.fromEntries(
      Object.entries(deps).map(([dep, range]) => {
        const inner = workspaceName(dep);
        if (inner) {
          if (!versions[inner]) throw new Error(`packages: ${pkg.name} uses ${dep}, which is not published`);
          return [`${scope}/${inner}`, `^${versions[inner]}`];
        }
        if (range === 'catalog:') {
          if (!catalog[dep]) throw new Error(`packages: ${dep} is not in the catalog`);
          return [dep, catalog[dep]];
        }
        if (range.startsWith('workspace:'))
          throw new Error(`packages: ${dep} is a workspace package outside @aiqa`);
        return [dep, range];
      }),
    );
  const dependencies = rename(pkg.dependencies);
  const peerDependencies = rename(pkg.peerDependencies);
  for (const dep of PEER_DEPENDENCIES) {
    const range = dependencies[dep] ?? peerDependencies[dep];
    if (!range) continue;
    delete dependencies[dep];
    peerDependencies[dep] = /^\d/.test(range) ? `^${range}` : range;
  }
  const sourceExports = pkg.exports ?? { '.': pkg.main ?? './src/index.ts' };
  const exports = Object.fromEntries(
    Object.entries(sourceExports).map(([subpath, file]) => [
      subpath,
      { types: `${distPath(file)}.d.ts`, default: `${distPath(file)}.js` },
    ]),
  );
  const out = {
    name: `${scope}/${name}`,
    version: pkg.version,
    description: pkg.description,
    license: pkg.license ?? 'MIT',
    repository: { type: 'git', url: `git+${repository}.git`, directory: `packages/${name}` },
    main: exports['.'].default,
    types: exports['.'].types,
    exports,
    files: ['dist'],
    engines: { node: '>=22.12' },
    dependencies,
    peerDependencies: Object.keys(peerDependencies).length ? peerDependencies : undefined,
    publishConfig: { registry: REGISTRY },
  };
  // Leave out the fields this package has no value for (a description, peer dependencies).
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined));
}

/** Compiled code and declarations name the published packages, not the workspace ones. */
export function renameImports(text, names, scope) {
  return text.replace(/(["'])@aiqa\/([a-z0-9-]+)(?=["'/])/g, (whole, quote, name) =>
    names.includes(name) ? `${quote}${scope}/${name}` : whole,
  );
}

function compile(names) {
  const build = path.join(WORK, 'build');
  fs.rmSync(build, { recursive: true, force: true });
  fs.mkdirSync(WORK, { recursive: true });
  const tsconfig = path.join(WORK, 'tsconfig.json');
  fs.writeFileSync(
    tsconfig,
    JSON.stringify(
      {
        extends: '../../tsconfig.base.json',
        compilerOptions: {
          noEmit: false,
          declaration: true,
          module: 'node20',
          moduleResolution: 'node16',
          rootDir: '../../packages',
          outDir: 'build',
        },
        include: names.map((n) => `../../packages/${n}/src`),
      },
      null,
      2,
    ),
  );
  execFileSync(path.join(ROOT, 'node_modules', '.bin', 'tsc'), ['-p', tsconfig], { stdio: 'inherit' });
  return build;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}

function repositoryUrl() {
  const repo = process.env.GITHUB_REPOSITORY ?? 'logeshlodi/AI-QA-Platform';
  return `https://github.com/${repo}`;
}

export function defaultScope(env = process.env) {
  const owner = env.AIQA_PACKAGE_SCOPE ?? env.GITHUB_REPOSITORY_OWNER ?? 'logeshlodi';
  return `@${owner.replace(/^@/, '').toLowerCase()}`;
}

function pack(scope) {
  const names = packageClosure();
  const versions = Object.fromEntries(names.map((n) => [n, manifest(n).version]));
  const catalog = readCatalog(fs.readFileSync(path.join(ROOT, 'pnpm-workspace.yaml'), 'utf8'));
  const build = compile(names);
  const stage = path.join(WORK, 'stage');
  const tarballs = path.join(WORK, 'tarballs');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.rmSync(tarballs, { recursive: true, force: true });
  fs.mkdirSync(tarballs, { recursive: true });
  for (const name of names) {
    const dir = path.join(stage, name);
    fs.cpSync(path.join(build, name, 'src'), path.join(dir, 'dist'), { recursive: true });
    for (const file of walk(path.join(dir, 'dist')))
      fs.writeFileSync(file, renameImports(fs.readFileSync(file, 'utf8'), names, scope));
    const pkg = publishedManifest(manifest(name), { scope, catalog, versions, repository: repositoryUrl() });
    fs.writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
    fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(dir, 'LICENSE'));
    const readme = path.join(ROOT, 'packages', name, 'README.md');
    if (fs.existsSync(readme)) fs.copyFileSync(readme, path.join(dir, 'README.md'));
    execFileSync('npm', ['pack', '--silent', '--pack-destination', tarballs], { cwd: dir, stdio: 'ignore' });
    console.log(`${pkg.name}@${pkg.version}`);
  }
  return { names, stage, tarballs };
}

/** The consumer example, set to install the tarballs: its own dependencies and every transitive one. */
export function consumerManifest(pkg, tarballFiles, scope) {
  const local = {};
  // npm pack names a tarball <scope>-<name>-<version>.tgz; the name ends before the first "-<digit>".
  const prefix = `${scope.slice(1)}-`;
  for (const file of tarballFiles) {
    const base = path.basename(file);
    if (!base.startsWith(prefix) || !base.endsWith('.tgz')) continue;
    const rest = base.slice(prefix.length);
    const end = rest.search(/-\d/);
    if (end > 0) local[`${scope}/${rest.slice(0, end)}`] = `file:${file}`;
  }
  const dependencies = Object.fromEntries(
    Object.entries(pkg.dependencies ?? {}).map(([dep, range]) => [dep, local[dep] ?? range]),
  );
  return { ...pkg, dependencies, overrides: { ...pkg.overrides, ...local } };
}

function consumer(target, scope) {
  if (!target) throw new Error('packages consumer: name the folder to write the consumer to');
  const tarballs = path.join(WORK, 'tarballs');
  if (!fs.existsSync(tarballs)) throw new Error('packages consumer: run `pack` first');
  const dest = path.resolve(target);
  fs.cpSync(path.join(ROOT, 'examples', 'package-consumer'), dest, { recursive: true });
  const files = fs.readdirSync(tarballs).map((f) => path.join(tarballs, f));
  const pkg = consumerManifest(readJson(path.join(dest, 'package.json')), files, scope);
  fs.writeFileSync(path.join(dest, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  fs.rmSync(path.join(dest, '.npmrc'), { force: true });
  console.log(`consumer written to ${dest}, installing ${files.length} local packages`);
}

function publish(send) {
  const stage = path.join(WORK, 'stage');
  if (!fs.existsSync(stage)) throw new Error('packages publish: run `pack` first');
  for (const name of packageClosure()) {
    const dir = path.join(stage, name);
    const { name: published, version } = readJson(path.join(dir, 'package.json'));
    if (!send) {
      console.log(`would publish ${published}@${version} to ${REGISTRY} (add --send to publish)`);
      continue;
    }
    execFileSync('npm', ['publish', '--registry', REGISTRY], { cwd: dir, stdio: 'inherit' });
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [command, ...rest] = process.argv.slice(2);
  const scopeAt = rest.indexOf('--scope');
  const scope = scopeAt >= 0 ? `@${rest[scopeAt + 1].replace(/^@/, '')}` : defaultScope();
  try {
    if (command === 'pack') pack(scope);
    else if (command === 'consumer')
      consumer(
        rest.find((a, i) => !a.startsWith('--') && rest[i - 1] !== '--scope'),
        scope,
      );
    else if (command === 'publish') publish(rest.includes('--send'));
    else throw new Error('usage: packages.mjs pack | consumer <dir> | publish [--send] [--scope <owner>]');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
