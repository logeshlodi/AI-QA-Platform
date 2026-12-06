// Snapshot tests (docs/testing-pyramid.md): the files `aiqa new project` writes, for each kind, kept
// under __snapshots__/. A template change shows up as a readable diff and is accepted on purpose
// (`pnpm test:unit -u`). render.test.ts checks the behaviour; this keeps the exact text.
import { describe, expect, it } from 'vitest';
import { PROJECT_KINDS, renderProject } from '../src';

describe('starter project templates', () => {
  for (const kind of PROJECT_KINDS)
    it(`"${kind}" project files`, async () => {
      const files = renderProject({ name: 'demo-suite', kind, date: new Date('2026-12-02T00:00:00Z') });
      const text = files.map((f) => `=== ${f.path} ===\n${f.content.trimEnd()}\n`).join('\n');
      await expect(text).toMatchFileSnapshot(`__snapshots__/project-${kind}.txt`);
    });
});
