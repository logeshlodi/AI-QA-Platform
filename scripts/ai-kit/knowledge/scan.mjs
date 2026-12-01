#!/usr/bin/env node
// Finds the domain facts that can be read straight from the code and writes them as records:
//   service-boundary  every app and package (package.json name and description)
//   endpoint          OpenAPI paths in the services, Next.js route handlers, gRPC rpcs in .proto files
//   topic             entries of an exported TOPICS object
//   event-schema      exported zod schemas (z.object) in services
//   data-model        CREATE TABLE statements, with columns and CHECK constraints
//   config-flag       process.env variables read in config files, with their defaults
//
//   node scripts/ai-kit/knowledge/scan.mjs            rewrite the scan records, keep manual ones
//   node scripts/ai-kit/knowledge/scan.mjs --dry-run  print what would change, write nothing
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DOMAIN_DIR } from './schema.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const slug = (s) =>
  String(s)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'root';

function walk(dir, keep) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (['node_modules', 'dist', '.next', '.astro', 'tests', 'test-results'].includes(e.name)) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, keep) : keep(p) ? [p] : [];
  });
}

/** Every record the code shows right now, for the repository at `root`. Pure: reads only. */
export function scan(root = ROOT) {
  const out = [];
  const rel = (p) => path.relative(root, p).replaceAll('\\', '/');
  const add = (service, kind, key, name, summary, file, line, details = {}) =>
    out.push({
      id: `${slug(service)}.${kind}.${slug(key)}`,
      kind,
      name,
      summary: summary.slice(0, 400),
      service,
      source: { file: rel(file), line },
      details,
      origin: 'scan',
    });

  const units = ['apps', 'packages'].flatMap((top) =>
    fs.existsSync(path.join(root, top))
      ? fs
          .readdirSync(path.join(root, top), { withFileTypes: true })
          .filter((e) => e.isDirectory() && fs.existsSync(path.join(root, top, e.name, 'package.json')))
          .map((e) => ({ dir: path.join(root, top, e.name), service: e.name, deployable: top === 'apps' }))
      : [],
  );

  for (const { dir, service, deployable } of units) {
    const pkgFile = path.join(dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    const deps = Object.keys({ ...pkg.dependencies }).filter((d) => d.startsWith('@aiqa/'));
    add(
      service,
      'service-boundary',
      service,
      pkg.name,
      pkg.description || `${deployable ? 'App' : 'Package'} ${pkg.name}`,
      pkgFile,
      1,
      {
        deployable,
        dependsOn: deps,
      },
    );

    const files = walk(
      path.join(dir, 'src'),
      (p) => /\.(ts|tsx|mjs)$/.test(p) && !/\.(spec|test)\.tsx?$/.test(p),
    );
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      const isConfig = /(^|[\\/])(config|env)[^\\/]*\.(ts|mjs)$/.test(file);

      // OpenAPI paths: a quoted path key, then method keys with operationId and summary below them.
      if (lines.some((l) => /^\s*paths:\s*\{/.test(l))) {
        let current = null;
        lines.forEach((l, i) => {
          const p = /^\s*'(\/[^']*)':\s*\{/.exec(l);
          if (p) current = p[1];
          const m = /^\s*(get|post|put|patch|delete):\s*\{/.exec(l);
          if (current && m) {
            const near = lines.slice(i, i + 8).join('\n');
            const op = /operationId:\s*'([^']+)'/.exec(near)?.[1];
            const summary = /summary:\s*'([^']+)'/.exec(near)?.[1] ?? '';
            const method = m[1].toUpperCase();
            add(
              service,
              'endpoint',
              `${method} ${current}`,
              `${method} ${current}`,
              summary || `${method} ${current}`,
              file,
              i + 1,
              {
                protocol: 'http',
                operationId: op,
              },
            );
          }
        });
      }

      // Next.js route handlers: app/api/<path>/route.ts exporting GET, POST, ...
      const route = /[\\/]app[\\/](api[\\/].*?)[\\/]route\.tsx?$/.exec(file);
      if (route) {
        const urlPath = `/${route[1].replaceAll('\\', '/').replace(/\[([^\]]+)\]/g, '{$1}')}`;
        lines.forEach((l, i) => {
          const m = /^export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/.exec(l);
          if (m)
            add(
              service,
              'endpoint',
              `${m[1]} ${urlPath}`,
              `${m[1]} ${urlPath}`,
              `Next.js route handler for ${m[1]} ${urlPath}`,
              file,
              i + 1,
              { protocol: 'http' },
            );
        });
      }

      // Topics: export const TOPICS = { key: 'name', ... }
      const topicsAt = lines.findIndex((l) => /export const TOPICS\s*=\s*\{/.test(l));
      if (topicsAt >= 0)
        for (let i = topicsAt + 1; i < lines.length && !/^\s*\}/.test(lines[i]); i++) {
          const t = /^\s*(\w+):\s*'([^']+)'/.exec(lines[i]);
          if (t)
            add(service, 'topic', t[2], t[2], `Topic ${t[2]} (TOPICS.${t[1]})`, file, i + 1, { key: t[1] });
        }

      // Zod schemas exported from services: the contract of what crosses a boundary.
      if (deployable)
        lines.forEach((l, i) => {
          const s = /^export const (\w+)\s*=\s*z\s*$|^export const (\w+)\s*=\s*z\.object\(/.exec(l);
          if (s) {
            const name = s[1] ?? s[2];
            const near = lines.slice(i, i + 3).join(' ');
            if (/z\.object|^\s*\.object/.test(near) || s[2])
              add(service, 'event-schema', name, name, `zod schema ${name}`, file, i + 1, {});
          }
        });

      // Tables: CREATE TABLE name ( columns ... );
      lines.forEach((l, i) => {
        const t = /CREATE TABLE(?: IF NOT EXISTS)?\s+(\w+)\s*\(/i.exec(l);
        if (!t) return;
        const columns = [];
        for (let j = i + 1; j < lines.length && !/^\s*\);?/.test(lines[j]); j++) {
          const c = /^\s*(\w+)\s+([A-Z]+(?:\(\d+\))?)(.*?),?\s*$/.exec(lines[j]);
          if (c && !/^(PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|CHECK)$/i.test(c[1]))
            columns.push({
              name: c[1],
              type: c[2].toLowerCase(),
              constraints: c[3].replace(/,$/, '').trim() || undefined,
            });
        }
        add(
          service,
          'data-model',
          t[1],
          `${t[1]} table`,
          `Table ${t[1]} with ${columns.length} columns`,
          file,
          i + 1,
          { columns },
        );
      });

      // Configuration read from the environment, with the default after ?? or ||.
      if (isConfig) {
        const seen = new Set();
        lines.forEach((l, i) => {
          for (const m of l.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)(?:\s*(?:\?\?|\|\|)\s*([^,)\n]+))?/g)) {
            if (seen.has(m[1])) continue;
            seen.add(m[1]);
            const raw = m[2]?.trim().replace(/^['"]|['"]$/g, '');
            const def = raw === 'undefined' || raw === 'null' ? undefined : raw;
            const secret = /PASSWORD|SECRET|TOKEN|KEY/.test(m[1]);
            add(
              service,
              'config-flag',
              m[1],
              m[1],
              `Environment variable ${m[1]}${def && !secret ? `, default ${def}` : ''}`,
              file,
              i + 1,
              {
                default: secret ? undefined : def,
              },
            );
          }
        });
      }
    }

    // gRPC: service X { rpc Y(Request) returns (Response); }
    for (const file of walk(dir, (p) => p.endsWith('.proto'))) {
      fs.readFileSync(file, 'utf8')
        .split('\n')
        .forEach((l, i) => {
          const r = /^\s*rpc\s+(\w+)\s*\((\w+)\)\s*returns\s*\((\w+)\)/.exec(l);
          if (r)
            add(
              service,
              'endpoint',
              `grpc ${r[1]}`,
              `gRPC ${r[1]}`,
              `gRPC ${r[1]}(${r[2]}) returns ${r[3]}`,
              file,
              i + 1,
              { protocol: 'grpc' },
            );
        });
    }
  }

  // Ids must be unique: a second record with the same id gets its line appended.
  const seen = new Map();
  for (const r of out) {
    const n = seen.get(r.id) ?? 0;
    seen.set(r.id, n + 1);
    if (n) r.id = `${r.id}-${r.source.line}`;
  }
  return out.map((r) => JSON.parse(JSON.stringify(r))); // drop undefined fields
}

/** Reads every record file in the domain folder. */
export function readRecords(root = ROOT) {
  const dir = path.join(root, DOMAIN_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl') && !f.startsWith('domain-summary'))
    .sort()
    .flatMap((f) =>
      fs
        .readFileSync(path.join(dir, f), 'utf8')
        .split('\n')
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => line.trim())
        .map(({ line, i }) => {
          try {
            return { ...JSON.parse(line), __file: `${DOMAIN_DIR}/${f}`, __line: i + 1 };
          } catch (e) {
            return { __file: `${DOMAIN_DIR}/${f}`, __line: i + 1, __error: e.message };
          }
        }),
    );
}

/** A copy of a record without the reader's bookkeeping fields (and without `extra` keys). */
export const withoutMeta = (r, ...extra) => {
  const copy = { ...r };
  for (const k of ['__file', '__line', '__error', ...extra]) delete copy[k];
  return copy;
};
const strip = (r) => withoutMeta(r, 'updated');
const same = (a, b) => JSON.stringify(strip(a)) === JSON.stringify(strip(b));

/** Merges fresh scan records with the stored ones: manual records stay, unchanged scan records keep their date. */
export function merge(stored, fresh, today) {
  const old = new Map(stored.filter((r) => r.origin === 'scan').map((r) => [r.id, r]));
  const scanned = fresh.map((r) => ({
    ...r,
    updated: old.has(r.id) && same(old.get(r.id), r) ? old.get(r.id).updated : today,
  }));
  const manual = stored.filter((r) => r.origin !== 'scan' && !r.__error).map((r) => withoutMeta(r));
  const added = scanned.filter((r) => !old.has(r.id)).length;
  const changed = scanned.filter((r) => old.has(r.id) && !same(old.get(r.id), r)).length;
  const removed = [...old.keys()].filter((id) => !fresh.some((r) => r.id === id)).length;
  return { records: [...scanned, ...manual], added, changed, removed };
}

function main(args) {
  const today = new Date().toISOString().slice(0, 10);
  const { records, added, changed, removed } = merge(readRecords(), scan(), today);
  console.log(
    `knowledge: ${records.length} records (${added} new, ${changed} changed, ${removed} gone since the last scan).`,
  );
  if (args.includes('--dry-run')) return;
  const dir = path.join(ROOT, DOMAIN_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const byKind = new Map();
  for (const r of records) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r]);
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl') && !f.startsWith('domain-summary')))
    if (!byKind.has(f.replace(/\.jsonl$/, ''))) fs.rmSync(path.join(dir, f));
  for (const [kind, list] of byKind) {
    list.sort((a, b) => a.id.localeCompare(b.id));
    const order = ['id', 'kind', 'name', 'summary', 'service', 'source', 'details', 'origin', 'updated'];
    const text = list
      .map((r) => JSON.stringify(Object.fromEntries(order.filter((k) => k in r).map((k) => [k, r[k]]))))
      .join('\n');
    fs.writeFileSync(path.join(dir, `${kind}.jsonl`), `${text}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
