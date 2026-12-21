// Check for docs/samples/ (pnpm samples:check). The samples are published on the docs site and read by
// anyone, so CI fails on anything in them that should not leave the laptop:
//
//   secret     a token, a key or a password: GitHub, Slack, AWS and JWT shapes, a private key block,
//              and any `token`, `secret`, `password` or `api key` set to a long value;
//   e-mail     an e-mail address, unless it is at a reserved test domain (example.com, .test, .invalid);
//   host       a private network address (10.x, 172.16 to 31.x, 192.168.x) or a .local, .internal
//              or .corp host name; localhost and the public demo sites are fine;
//   path       a path on someone's machine (C:\Users\..., D:\Workspace, /home/<name>, /Users/<name>, also
//              with the backslashes doubled as JSON writes them):
//              it names the person and means nothing to a reader;
//   unlisted   a sample with no entry in docs/samples/README.md, so nobody knows what it shows.
//
// Pictures are not read for text; they are still checked for a README entry.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TEST_DOMAINS = /@(?:[a-z0-9-]+\.)*(?:example\.(?:com|org|net)|[a-z0-9-]+\.test|[a-z0-9-]+\.invalid)\b/i;

/** Each rule: its name, what it matches, and the fix. Exported for the unit test. */
export const RULES = [
  {
    rule: 'secret',
    pattern:
      /\bgh[pousr]_[A-Za-z0-9]{20,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\bAKIA[0-9A-Z]{16}\b|\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:api[_-]?key|token|secret|password)["']?\s*[:=]\s*["']?[A-Za-z0-9_\-+/]{12,}/i,
    fix: 'replace the value with a placeholder such as <token>',
  },
  {
    rule: 'e-mail',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
    allow: (match) => TEST_DOMAINS.test(match),
    fix: 'use an address at example.com',
  },
  {
    rule: 'host',
    pattern:
      /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:local|internal|corp)\b/i,
    fix: 'use localhost or the demo site the sample ran against',
  },
  {
    rule: 'path',
    pattern:
      /\b[A-Za-z]:(?:\\{1,2}|\/)(?:Users|Workspace)(?:\\|\/)|\/home\/[a-z][\w.-]*\/|\/Users\/[A-Za-z][\w.-]*\//,
    fix: 'make the path relative to the repository',
  },
];

const TEXT = /\.(md|json|jsonl|ts|txt|html|ya?ml|xml|log|csv|feature|patch)$/i;

/** Problems in one sample's text, each a full sentence in the repository's what/rule/fix form. */
export function problemsIn(file, text) {
  const problems = [];
  text.split('\n').forEach((line, i) => {
    for (const { rule, pattern, allow, fix } of RULES) {
      const global = new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`);
      const hit = [...line.matchAll(global)].map((m) => m[0]).find((m) => !allow?.(m));
      if (hit)
        problems.push(
          `${file}:${i + 1} — "${hit.slice(0, 40)}" breaks "${rule}": the samples are published, so it would be public. Fix: ${fix}.`,
        );
    }
  });
  return problems;
}

/** Samples the README does not mention by file name. */
export function unlisted(files, readme) {
  return files
    .filter((f) => path.basename(f) !== 'README.md' && !readme.includes(path.basename(f)))
    .map(
      (f) =>
        `${f} — has no entry in docs/samples/README.md: breaks "unlisted", so a reader cannot tell what it shows. Fix: add a line saying what it is and which command made it.`,
    );
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

/** Every problem under the samples folder. */
export function check(dir) {
  const files = walk(dir).map((f) => path.relative(process.cwd(), f).replaceAll('\\', '/'));
  const readme = readFileSync(path.join(dir, 'README.md'), 'utf8');
  return [
    ...files.filter((f) => TEXT.test(f)).flatMap((f) => problemsIn(f, readFileSync(f, 'utf8'))),
    ...unlisted(files, readme),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = path.resolve(import.meta.dirname, '..', 'docs', 'samples');
  const problems = check(dir);
  for (const p of problems) console.error(p);
  console.log(problems.length ? `${problems.length} problem(s) in docs/samples/.` : 'docs/samples/: clean.');
  process.exit(problems.length ? 1 : 0);
}
