#!/usr/bin/env node
// Checks every domain record: valid shape, unique id, the cited file exists and has that line, and the
// file a record sits in matches its kind. Warns (without failing) when scan records are out of date.
//
//   node scripts/ai-kit/knowledge/validate.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { record } from './schema.mjs';
import { merge, readRecords, scan, withoutMeta } from './scan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Problems (fail CI) and warnings (shown only) for the records under `root`. */
export function validateRecords(root = ROOT) {
  const problems = [];
  const ids = new Map();
  const stored = readRecords(root);
  const lineCount = new Map();
  for (const r of stored) {
    const where = `${r.__file}:${r.__line}`;
    if (r.__error) {
      problems.push(`${where}: not valid JSON (${r.__error})`);
      continue;
    }
    const { __file } = r;
    const data = withoutMeta(r);
    const parsed = record.safeParse(data);
    if (!parsed.success) {
      for (const i of parsed.error.issues)
        problems.push(`${where}: ${i.path.join('.') || '(record)'}: ${i.message}`);
      continue;
    }
    if (path.basename(__file) !== `${data.kind}.jsonl`)
      problems.push(`${where}: a ${data.kind} record belongs in ${data.kind}.jsonl`);
    if (ids.has(data.id)) problems.push(`${where}: id ${data.id} is also used at ${ids.get(data.id)}`);
    ids.set(data.id, where);
    const file = path.join(root, data.source.file);
    if (!fs.existsSync(file)) {
      problems.push(`${where}: source.file ${data.source.file} does not exist`);
      continue;
    }
    if (!lineCount.has(file)) lineCount.set(file, fs.readFileSync(file, 'utf8').split('\n').length);
    if (data.source.line > lineCount.get(file))
      problems.push(
        `${where}: source.line ${data.source.line} is past the end of ${data.source.file} (${lineCount.get(file)} lines)`,
      );
  }
  const { added, changed, removed } = merge(
    stored.filter((r) => !r.__error),
    scan(root),
    '',
  );
  const warnings =
    added || changed || removed
      ? [
          `scan records are out of date (${added} new, ${changed} changed, ${removed} gone): run pnpm knowledge:scan`,
        ]
      : [];
  return { problems, warnings, count: stored.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { problems, warnings, count } = validateRecords();
  for (const w of warnings) console.warn(`knowledge: warning: ${w}`);
  if (problems.length) {
    console.error(`knowledge: ${problems.length} problem(s):`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`knowledge: ${count} records valid.`);
}
