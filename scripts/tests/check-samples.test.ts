// Unit tests for check-samples.mjs: tokens, private addresses, hosts and laptop paths found in
// samples.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { check, problemsIn, unlisted } from '../check-samples.mjs';

describe('problemsIn', () => {
  it('finds a token, a private e-mail address, a private host and a laptop path, each by its rule', () => {
    const text = [
      '{ "token": "ghp_abcdefghijklmnopqrstuvwxyz1234" }',
      'Reported by someone@gmail.com',
      'Ran against http://192.168.1.20:3000',
      'Saved to D:\\Workspace\\Playwright Workplace\\report.html',
    ].join('\n');
    const problems = problemsIn('docs/samples/x.md', text);
    expect(problems.map((p) => p.match(/breaks "([^"]+)"/)![1])).toEqual([
      'secret',
      'e-mail',
      'host',
      'path',
    ]);
    expect(problems[0]).toMatch(/^docs\/samples\/x\.md:1 — /);
  });

  it('allows what the samples are meant to show: test addresses, localhost, the demo sites, placeholders', () => {
    const text = [
      '"email": "bianka_stokes10@example.com"',
      'qa-admin@aiqa.test signed in at http://localhost:3200',
      'Page: https://www.saucedemo.com/',
      '"token": "<token>"',
      'file: tests/e2e/checkout.spec.ts',
    ].join('\n');
    expect(problemsIn('docs/samples/ok.md', text)).toEqual([]);
  });

  it('finds a Windows path with the backslashes doubled, as JSON writes it', () => {
    expect(problemsIn('a.json', '{ "path": "C:\\\\Users\\\\someone\\\\a.txt" }')).toHaveLength(1);
  });
});

describe('unlisted', () => {
  it('names a sample the README does not mention, and never the README itself', () => {
    const readme = '| `kpis.json` | the KPIs |';
    expect(
      unlisted(['docs/samples/README.md', 'docs/samples/kpis.json', 'docs/samples/new.json'], readme),
    ).toEqual([expect.stringContaining('docs/samples/new.json — has no entry')]);
  });
});

describe('check', () => {
  it('reads every text file under the folder, and skips pictures for text', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'samples-'));
    fs.writeFileSync(path.join(dir, 'README.md'), '`a.md` and `shot.png`\n');
    fs.writeFileSync(path.join(dir, 'a.md'), 'see /home/someone/x\n');
    fs.writeFileSync(path.join(dir, 'shot.png'), 'someone@gmail.com');
    const problems = check(dir);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('breaks "path"');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('passes on the committed samples', () => {
    expect(check(path.resolve(__dirname, '..', '..', 'docs', 'samples'))).toEqual([]);
  });
});
