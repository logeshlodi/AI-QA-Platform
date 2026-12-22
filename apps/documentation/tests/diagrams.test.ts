// Checks that every Mermaid diagram in docs/ parses.
import fs from 'node:fs';
import path from 'node:path';
import mermaid from 'mermaid';
import { describe, expect, it } from 'vitest';

const DOCS = path.resolve(__dirname, '..', '..', '..', 'docs');

function markdownFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? markdownFiles(path.join(dir, e.name))
        : e.name.endsWith('.md')
          ? [path.join(dir, e.name)]
          : [],
    );
}

const diagrams = markdownFiles(DOCS).flatMap((file) =>
  [...fs.readFileSync(file, 'utf8').matchAll(/^```mermaid\n([\s\S]*?)\n```$/gm)].map((m, i) => ({
    name: `${path.relative(DOCS, file).replaceAll('\\', '/')} #${i + 1}`,
    text: m[1]!,
  })),
);

// The docs site draws these with Mermaid in the browser, and a diagram that does not parse shows
// as an error there and stops the architecture PDF. GitHub's own Mermaid is more forgiving, so
// this is where a diagram is checked against the version the site ships.
describe('Mermaid diagrams in docs/', () => {
  it('finds the diagrams', () => {
    expect(diagrams.length).toBeGreaterThan(10);
  });

  it.each(diagrams)('$name parses', async ({ text }) => {
    await expect(mermaid.parse(text)).resolves.toBeTruthy();
  });
});
