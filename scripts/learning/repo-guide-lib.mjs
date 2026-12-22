// The folder and file guide's pure parts (the learning track): which files it covers, what each
// one says it is for, what it imports, and the Markdown page for one area of the repository. The
// command (repo-guide.mjs) reads the repository and writes the pages; these functions have unit
// tests in scripts/tests/learning.test.ts.
import path from 'node:path';

/** Generated copies of ai-kit/ and the assistants' own folders: the source is covered once. */
const SKIPPED = [
  /^\.claude\//,
  /^\.codex\//,
  /^\.kilo\//,
  /^\.github\/(skills|prompts|agents|instructions)\//,
  /(^|\/)node_modules\//,
  /(^|\/)__snapshots__\//,
  /(^|\/)__screenshots__\//,
];

/** The files the guide gives an entry: code, scripts, workflows, Dockerfiles and compose files. */
export function isCovered(file) {
  if (SKIPPED.some((pattern) => pattern.test(file))) return false;
  if (/\.(ts|tsx|mjs|cjs|js|sh|ps1)$/.test(file) && !file.endsWith('.d.ts')) return true;
  if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(file)) return true;
  if (/(^|\/)Dockerfile[^/]*$/.test(file) || /(^|\/)Jenkinsfile[^/]*$/.test(file)) return true;
  return /^infrastructure\/.*\.(ya?ml)$/.test(file) && !/\/templates\//.test(file);
}

/**
 * The area a file belongs to, one page each: a workspace package or app, or a top-level folder
 * (a second level for infrastructure/ and scripts/, which hold several unrelated things).
 */
export function areaOf(file) {
  const parts = file.split('/');
  if (parts.length === 1) return '(root)';
  if (['apps', 'packages', 'infrastructure'].includes(parts[0]) && parts.length > 2)
    return `${parts[0]}/${parts[1]}`;
  if (parts[0] === '.github' && parts.length > 2) return `.github/${parts[1]}`;
  return parts[0];
}

const HASH_COMMENT = /\.(sh|ps1|ya?ml)$|(^|\/)(Dockerfile|Jenkinsfile)[^/]*$/;

/**
 * What a file says it is for: its opening comment, before any code other than imports, a shebang
 * or a 'use client' line. The repository's rule is that every file starts with one (AGENTS.md).
 * Undefined when there is none: such files are listed in missing-purpose.json until they get one.
 */
export function purposeOf(file, text) {
  const lines = text
    .replaceAll('\r\n', '\n')
    .replace(/^#!.*\n/, '')
    .split('\n');
  const comment = [];
  if (HASH_COMMENT.test(file)) {
    for (const raw of lines) {
      const line = raw.trim();
      if (line === '' && comment.length === 0) continue;
      if (/^(#|\/\/)/.test(line)) {
        // A Jenkinsfile is Groovy: its comments start with //.
        const body = line.replace(/^(#+|\/\/)\s?/, '');
        if (/^(syntax=|escape=)/.test(body)) continue;
        comment.push(body);
        continue;
      }
      if (line.startsWith('<#')) continue;
      break;
    }
  } else {
    let i = 0;
    while (i < lines.length) {
      const line = lines[i].trim();
      const preamble =
        line === '' ||
        /^(import\b|export \* from|export \{[^}]*\} from|['"]use (client|server)['"])/.test(line) ||
        line.startsWith('} from ') ||
        /^[A-Za-z_$][\w$]*,?$/.test(line) ||
        /^type [\w{ ,}]+ from /.test(line);
      if (preamble) {
        if (comment.length) break;
        i += 1;
        continue;
      }
      if (line.startsWith('//')) {
        comment.push(line.replace(/^\/\/\s?/, ''));
        i += 1;
        continue;
      }
      if (line.startsWith('/*')) {
        for (; i < lines.length; i += 1) {
          comment.push(
            lines[i]
              .trim()
              .replace(/^\/\*\*?\s?/, '')
              .replace(/\*\/$/, '')
              .replace(/^\*\s?/, ''),
          );
          if (lines[i].includes('*/')) break;
        }
      }
      break;
    }
  }
  const text2 = comment
    .filter((line) => !/^(eslint|prettier|@ts-|NOSONAR|nosemgrep)/i.test(line.trim()))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text2.length >= 15 ? text2 : undefined;
}

/** The first one or two sentences of a purpose: what an index line has room for. */
export function summary(purpose, max = 280) {
  // A sentence ends at '.', '!' or '?' before a space or the end; splitting there keeps the end marks.
  const sentences = purpose.split(/(?<=[.!?])\s+/);
  let out = '';
  for (const sentence of sentences) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (out && next.length > max) break;
    out = next;
  }
  out = out.trim() || purpose;
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out;
}

/** The module specifiers a JavaScript or TypeScript file imports, re-exports or requires. */
export function importsOf(text) {
  const found = new Set();
  const patterns = [
    // `import … from 'x'` and `import 'x'`: the [^'";]* part cannot run past the quote it ends at.
    /\bimport\s[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bexport\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g,
    /\b(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) for (const m of text.matchAll(pattern)) found.add(m[1]);
  return [...found].sort((a, b) => a.localeCompare(b));
}

/** The names a file exports (functions, classes, constants, types), in the order they appear. */
export function exportsOf(text) {
  const names = [];
  for (const m of text.matchAll(
    /^export\s+(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm,
  ))
    if (!names.includes(m[1])) names.push(m[1]);
  return names;
}

const EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.mjs',
  '.js',
  '.cjs',
  '/index.ts',
  '/index.tsx',
  '/index.mjs',
  '/index.js',
];

/**
 * The repository file a relative import points at, or undefined for a package import. A `.js`
 * specifier in TypeScript names the `.ts` file that compiles to it.
 */
export function resolveImport(fromFile, specifier, files) {
  if (!specifier.startsWith('.')) return undefined;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  const candidates = [base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx')];
  for (const extension of EXTENSIONS) candidates.push(base + extension);
  return candidates.find((candidate) => files.has(candidate));
}

/** A folder tree as `tree` draws it, a few levels deep, folders first, for one area. */
export function treeOf(root, files, depth = 3) {
  const node = { dirs: new Map(), files: [] };
  for (const file of files) {
    const parts = file.slice(root.length + 1).split('/');
    let here = node;
    parts.slice(0, -1).forEach((part) => {
      if (!here.dirs.has(part)) here.dirs.set(part, { dirs: new Map(), files: [] });
      here = here.dirs.get(part);
    });
    here.files.push(parts.at(-1));
  }
  const lines = [`${root}/`];
  const walk = (current, prefix, level) => {
    const entries = [
      ...[...current.dirs.keys()]
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({ name: `${name}/`, dir: current.dirs.get(name) })),
      ...current.files.sort((a, b) => a.localeCompare(b)).map((name) => ({ name })),
    ];
    entries.forEach((entry, index) => {
      const last = index === entries.length - 1;
      lines.push(`${prefix}${last ? '└── ' : '├── '}${entry.name}`);
      if (entry.dir && level < depth) walk(entry.dir, `${prefix}${last ? '    ' : '│   '}`, level + 1);
      else if (entry.dir) lines.push(`${prefix}${last ? '    ' : '│   '}└── …`);
    });
  };
  walk(node, '', 1);
  return lines.join('\n');
}

/** The file name a page for an area gets: `packages/ai-agents` → `packages-ai-agents.md`. */
export function pageName(area) {
  return `${area.replace(/^\./, '').replace(/[()]/g, '').replace(/[/.]+/g, '-') || 'root'}.md`;
}

const list = (items, empty) => (items.length ? items.map((item) => `\`${item}\``).join(', ') : empty);

/**
 * One area's page: the hand-written entry (why it exists, why the name, what breaks without it,
 * who calls it, how it runs), what it depends on and who depends on it, its tree, and every file.
 */
export function renderArea({ area, entry, files, facts, dependsOn, dependents }) {
  const out = [`# ${area}`, ''];
  out.push(
    "_Generated by `pnpm learning:guide` from `scripts/learning/folders.json` and each file's opening comment. " +
      'Edit those, not this page._',
    '',
  );
  out.push('## Why it exists', '', entry.why, '');
  out.push('## Why the name', '', entry.name, '');
  out.push('## What breaks without it', '', entry.ifDeleted, '');
  out.push('## Who calls it', '', entry.calledBy, '');
  out.push(
    '## What it depends on',
    '',
    dependsOn.length ? dependsOn.map((d) => `- \`${d}\``).join('\n') : 'Nothing else in the repository.',
    '',
  );
  out.push(
    '## What depends on it',
    '',
    dependents.length
      ? dependents.map((d) => `- \`${d}\``).join('\n')
      : 'Nothing else in the repository imports it.',
    '',
  );
  out.push('## How it runs', '', entry.flow, '');
  out.push(
    '## Folder tree',
    '',
    '```text',
    treeOf(
      area === '(root)' ? '.' : area,
      files.map((f) => (area === '(root)' ? `./${f}` : f)),
    ),
    '```',
    '',
  );
  out.push('## Files', '');
  for (const file of files) {
    const f = facts.get(file);
    out.push(`### \`${file}\``, '');
    out.push(
      f.purpose ? f.purpose : '_No opening comment yet: listed in `scripts/learning/missing-purpose.json`._',
      '',
    );
    if (f.exports.length) out.push(`- **Exports:** ${list(f.exports, '')}`);
    if (f.imports.length) out.push(`- **Depends on:** ${list(f.imports, '')}`);
    if (f.usedBy.length) out.push(`- **Used by:** ${list(f.usedBy, '')}`);
    if (f.testedBy.length) out.push(`- **Tested by (examples of use):** ${list(f.testedBy, '')}`);
    if (f.walkthrough?.some((s) => s.doc)) {
      out.push('', '**Walkthrough**, in the order the file declares it:', '');
      for (const s of f.walkthrough) out.push(`1. \`${s.name}\`${s.doc ? `: ${s.doc}` : ''}`);
    }
    if (f.questions?.length) {
      out.push('', '**Interview questions** this file answers (`pnpm aiqa quiz` asks them):', '');
      for (const q of f.questions) out.push(`- ${q.question} (\`${q.id}\`)`);
    }
    out.push('');
  }
  return `${out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`;
}

/**
 * The tests named after a source file in the same area: `src/redact.ts` is shown in use by
 * `tests/redact.test.ts`. Many tests import a package by its name, which no import graph resolves to
 * one file, so the name is the other way to find an example of a file in use.
 */
export function testsNamedFor(file, testFiles) {
  const base = path.posix.basename(file).replace(/\.[cm]?[jt]sx?$/, '');
  if (!base || base === 'index') return [];
  const area = areaOf(file);
  // The test's own name, with an optional part between: redact.test.ts, redact.live.test.ts.
  const named = (t) => {
    const name = path.posix.basename(t);
    return name.startsWith(`${base}.`) && /\.(test|spec)\.[cm]?[jt]sx?$/.test(name);
  };
  return testFiles.filter((t) => t !== file && areaOf(t) === area && named(t));
}

/** A Mermaid node id for any name: letters, digits and underscores only. */
export const nodeId = (name) => `n_${name.replaceAll(/\W/g, '_')}`;

/**
 * The pnpm workspace as a Mermaid flowchart, from each workspace package's name, folder and the
 * workspace packages its package.json depends on. An arrow points from a package to what it uses.
 */
export function workspaceGraph(workspacePackages) {
  const names = new Set(workspacePackages.map((p) => p.name));
  const lines = ['flowchart LR'];
  for (const group of ['apps', 'packages']) {
    const members = workspacePackages
      .filter((p) => p.dir.startsWith(`${group}/`))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!members.length) continue;
    lines.push(`  subgraph ${group}`);
    for (const p of members) lines.push(`    ${nodeId(p.name)}["${p.name}"]`);
    lines.push('  end');
  }
  for (const p of [...workspacePackages].sort((a, b) => a.name.localeCompare(b.name)))
    for (const dep of [...new Set(p.deps)]
      .filter((d) => names.has(d) && d !== p.name)
      .sort((a, b) => a.localeCompare(b)))
      lines.push(`  ${nodeId(p.name)} --> ${nodeId(dep)}`);
  return lines.join('\n');
}

/** The top of the folder structure as a Mermaid flowchart: the root, its folders, and each area under them. */
export function folderGraph(areas) {
  const lines = ['flowchart LR', '  root["repository root"]'];
  const tops = [...new Set(areas.filter((a) => a !== '(root)').map((a) => a.split('/')[0]))].sort((a, b) =>
    a.localeCompare(b),
  );
  for (const top of tops) {
    lines.push(`  root --> ${nodeId(top)}["${top}/"]`);
    for (const area of areas.filter((a) => a.startsWith(`${top}/`)).sort((a, b) => a.localeCompare(b)))
      lines.push(`  ${nodeId(top)} --> ${nodeId(area)}["${area.slice(top.length + 1)}"]`);
  }
  return lines.join('\n');
}

/**
 * A walkthrough of a code file: each exported declaration, in the order it appears, with the first
 * sentence of the doc comment just above it (or nothing, when it has none).
 */
export function walkthroughOf(text) {
  const steps = [];
  const pattern =
    /(?:\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*)?^export\s+(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm;
  for (const m of text.matchAll(pattern)) {
    if (steps.some((s) => s.name === m[2])) continue;
    const doc = (m[1] ?? '')
      .split('\n')
      .map((line) => line.replace(/^\s*\*\s?/, '').trim())
      .filter((line) => line && !line.startsWith('@'))
      .join(' ');
    steps.push({ name: m[2], doc: doc ? summary(doc, 200) : '' });
  }
  return steps;
}

/**
 * The interview questions in a question-bank source file, with the files each points at: read from
 * the TypeScript source by pattern, so this script needs no build. Used to list, for every file, the
 * questions whose answers it shows.
 */
export function questionsOf(source) {
  const found = [];
  for (const block of source.split(/\n\s*\{\s*\n/).slice(1)) {
    const id = /\bid:\s*['"]([^'"]+)['"]/.exec(block)?.[1];
    const question = /\bquestion:\s*(['"`])((?:\\.|(?!\1).)*)\1/s.exec(block)?.[2];
    const files = /\bfiles:\s*\[([^\]]*)\]/s.exec(block)?.[1];
    if (!id || !question || !files) continue;
    found.push({
      id,
      question: question.replaceAll(/\\(['"`])/g, '$1').replaceAll(/\s+/g, ' '),
      files: [...files.matchAll(/['"]([^'"]+)['"]/g)].map((f) => f[1]),
    });
  }
  return found;
}
