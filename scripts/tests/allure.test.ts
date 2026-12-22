// Unit tests for the Allure configuration in allurerc.mjs and the failure categories it uses.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ASSERTION, ENVIRONMENT, LOCATOR } from '../../packages/ai-engine/src/tasks/failure-analysis';
// @ts-expect-error -- a plain ESM config file with no type declarations
import config, { CATEGORY_PATTERNS, ciSystem } from '../../allurerc.mjs';

const ROOT = path.resolve(__dirname, '..', '..');

describe('Allure configuration (allurerc.mjs)', () => {
  it('sorts failures with the same rules as triage, so the report and the agents agree', () => {
    expect(CATEGORY_PATTERNS.environment.source).toBe(ENVIRONMENT.source);
    expect(CATEGORY_PATTERNS.test.source).toBe(LOCATOR.source);
    expect(CATEGORY_PATTERNS.product.source).toBe(ASSERTION.source);
    expect(config.categories.rules.map((r: { id: string }) => r.id)).toEqual([
      'quarantine',
      'flaky',
      'environment',
      'test',
      'product',
      'unknown',
    ]);
  });

  it('names the CI system from the variables each one sets', () => {
    expect(ciSystem({ GITHUB_ACTIONS: 'true' })).toBe('GitHub Actions');
    expect(ciSystem({ JENKINS_URL: 'http://localhost:8080/' })).toBe('Jenkins');
    expect(ciSystem({ TF_BUILD: 'True' })).toBe('Azure DevOps');
    expect(ciSystem({})).toBe('local');
  });

  it('files failures under the right categories in a generated report, and records history', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allure-cat-'));
    try {
      const results = path.join(dir, 'results');
      fs.mkdirSync(results);
      const failure = (uuid: string, message: string, labels: { name: string; value: string }[] = []) =>
        fs.writeFileSync(
          path.join(results, `${uuid}-result.json`),
          JSON.stringify({
            uuid,
            historyId: uuid,
            name: uuid,
            fullName: uuid,
            status: 'failed',
            stage: 'finished',
            start: 1,
            stop: 2,
            statusDetails: { message },
            labels,
          }),
        );
      failure('down', 'page.goto: net::ERR_CONNECTION_REFUSED at https://www.saucedemo.com/');
      failure('locator', "locator.click: Timeout 5000ms exceeded.\nwaiting for getByRole('button')");
      failure(
        'product',
        'expect(locator).toHaveText(expected) failed\nExpected: "$29.98"\nReceived: "$14.99"',
      );
      failure('other', 'TypeError: cannot read properties of undefined');
      // A quarantined test fails with a locator timeout, but counts as quarantined, not a test defect.
      failure('held', 'locator.click: Timeout 5000ms exceeded.', [{ name: 'tag', value: 'quarantine' }]);
      const cfg = path.join(dir, 'allurerc.mjs');
      // A file URL: an ES module import of a bare Windows path (D:/...) reads "D:" as a URL scheme.
      fs.writeFileSync(
        cfg,
        `import base from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'allurerc.mjs')).href)};\nexport default { ...base, output: 'report', historyPath: 'history.jsonl' };\n`,
      );
      // Node runs Allure's entry point directly: no shell, so paths with spaces work on Windows too.
      const cli = path.join(ROOT, 'node_modules', 'allure', 'cli.js');
      const run = spawnSync(process.execPath, [cli, 'generate', results, '--config', cfg], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
      const widget = JSON.parse(
        fs.readFileSync(path.join(dir, 'report', 'widgets', 'categories.json'), 'utf8'),
      ) as {
        nodes: Record<string, { type: string; name: string; childrenIds?: string[] }>;
      };
      const counts = Object.fromEntries(
        Object.values(widget.nodes)
          .filter((n) => n.type === 'category')
          .map((n) => [n.name.split(':')[0], n.childrenIds?.length ?? 0]),
      );
      expect(Object.keys(counts).sort()).toEqual([
        'Environment',
        'Not classified yet',
        'Product defect',
        'Quarantined',
        'Test defect',
      ]);
      expect(counts['Test defect']).toBe(1);
      expect(fs.readFileSync(path.join(dir, 'history.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 180_000); // generates a real report: slow on a busy Windows machine
});
