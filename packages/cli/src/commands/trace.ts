// aiqa trace: maps requirements to the specs that cover them and marks the ones nothing covers.
import fs from 'node:fs';
import path from 'node:path';
import { traceability, type TaggedSource } from '@aiqa/shared';

interface Requirement {
  id: string;
  area: string;
  title: string;
}

const SKIP = new Set([
  'node_modules',
  'dist',
  '.next',
  'playwright-report',
  'test-results',
  'allure-results',
  'target',
]);

/** Every spec and setup file under packages/ and apps/. */
export function specSources(root: string): TaggedSource[] {
  const out: TaggedSource[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(e.name) || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(spec|setup)\.ts$/.test(e.name))
        out.push({ file: path.relative(root, p).replaceAll('\\', '/'), source: fs.readFileSync(p, 'utf8') });
    }
  };
  for (const d of ['packages', 'apps']) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d));
  return out;
}

/** aiqa trace: each requirement in requirements.json and the specs that cover it. */
export function formatTrace(requirements: Requirement[], map: Map<string, string[]>): string {
  const rows = requirements.map((r) => {
    const files = map.get(r.id) ?? [];
    return `${files.length ? '  ' : '! '}${r.id.padEnd(7)} ${r.title}\n${files.length ? files.map((f) => `            ${f}`).join('\n') : '            (no test covers it yet)'}`;
  });
  const uncovered = requirements.filter((r) => !map.get(r.id)?.length).length;
  return `${rows.join('\n')}\n\n${requirements.length - uncovered} of ${requirements.length} requirements covered.`;
}

export function trace(root: string): { text: string; uncovered: number } {
  const { requirements } = JSON.parse(fs.readFileSync(path.join(root, 'requirements.json'), 'utf8')) as {
    requirements: Requirement[];
  };
  const map = traceability(
    requirements.map((r) => r.id),
    specSources(root),
  );
  return {
    text: formatTrace(requirements, map),
    uncovered: requirements.filter((r) => !map.get(r.id)?.length).length,
  };
}
