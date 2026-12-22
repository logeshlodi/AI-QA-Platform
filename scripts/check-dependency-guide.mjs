// Checks docs/dependency-guide.md against every package.json: each outside package named in a
// dependencies list has an entry, and no entry names a package that nothing uses any more. Run by
// `pnpm deps:guide` and in CI's quality job, so the guide cannot fall behind the manifests.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const GUIDE = 'docs/dependency-guide.md';
const FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
// This repository's own packages (and their published names) are documented in the folder guide.
const OWN = /^@(aiqa|logeshlodi)\//;

/** Outside package name -> the folders whose package.json lists it, from parsed manifests. */
export function packagesIn(manifests) {
  const used = new Map();
  for (const { dir, json } of manifests) {
    for (const field of FIELDS) {
      for (const name of Object.keys(json[field] ?? {})) {
        if (OWN.test(name)) continue;
        if (!used.has(name)) used.set(name, new Set());
        used.get(name).add(dir);
      }
    }
  }
  return used;
}

/**
 * Package names the guide documents: every backticked name in a `###` heading under a section
 * before "Named in the plan, not used here" (that section is about packages this repository does not use).
 */
export function documentedIn(markdown) {
  const documented = new Set();
  const body = markdown.split(/^## Named in the plan, not used here$/m)[0] ?? '';
  for (const line of body.split('\n')) {
    if (!line.startsWith('### ')) continue;
    for (const [, name] of line.matchAll(/`([^`]+)`/g)) documented.add(name);
  }
  return documented;
}

/** Problems as one line each, in the repository's what/rule/consequence/fix shape. */
export function compare(used, documented) {
  const missing = [...used.keys()]
    .filter((name) => !documented.has(name))
    .sort((a, b) => a.localeCompare(b))
    .map(
      (name) =>
        `${GUIDE} — ${name} (used in ${[...used.get(name)].sort((a, b) => a.localeCompare(b)).join(', ')}) breaks ` +
        `"every dependency documented": a reader meets a package the guide does not explain. ` +
        `Add a "### \`${name}\`" entry.`,
    );
  const stale = [...documented]
    .filter((name) => !used.has(name))
    .sort((a, b) => a.localeCompare(b))
    .map(
      (name) =>
        `${GUIDE} — ${name} breaks "no stale entries": no package.json lists it, so the entry describes ` +
        `code that is gone. Remove it, or move it under "Named in the plan, not used here".`,
    );
  return [...missing, ...stale];
}

/** Reads every tracked package.json and the guide, and compares them. */
export function check(root = process.cwd()) {
  const files = execFileSync('git', ['ls-files', 'package.json', '*/package.json'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  const manifests = files.map((file) => ({
    dir: path.dirname(file).replaceAll('\\', '/'),
    json: JSON.parse(readFileSync(path.join(root, file), 'utf8')),
  }));
  const used = packagesIn(manifests);
  const documented = documentedIn(readFileSync(path.join(root, GUIDE), 'utf8'));
  return { problems: compare(used, documented), packages: used.size };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { problems, packages } = check();
  for (const p of problems) console.error(p);
  console.log(
    problems.length
      ? `deps:guide: ${problems.length} problem(s).`
      : `deps:guide: all ${packages} outside packages documented.`,
  );
  process.exit(problems.length ? 1 : 0);
}
