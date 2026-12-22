// Unit tests for aiqa jira pull: the query for a sprint or epic and the requirement records it
// writes.
import { loadRecordings, startReplay, type ReplayServer } from '@aiqa/integrations';
import { ConfigError, parseEnv } from '@aiqa/shared';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkRepository,
  checkStaged,
  clearRecords,
  formatCheck,
  HOOK_MARKER,
  keywords,
  pullQuery,
  pullRequirements,
  readRecords,
  REQUIREMENTS_DIR,
  setHook,
  stagedFromDiff,
  writeRecord,
  type RequirementRecord,
} from '../src/commands/jira-memory';

const RECORDINGS = path.join(__dirname, '..', '..', 'integrations', 'recordings', 'jira');
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-jira-memory-'));

const record = (criteria: string[]): RequirementRecord => ({
  story: { id: 'SHOP-12', title: 'Cart badge', url: 'https://x.example/browse/SHOP-12', status: 'To Do' },
  source: 'jira',
  pulledAt: '2026-12-18T10:00:00.000Z',
  criteria: criteria.map((text, i) => ({ id: `AC${i + 1}`, text })),
});

describe('pullQuery', () => {
  it('builds the query from a sprint number or an epic key only', () => {
    expect(pullQuery({ sprint: '12' })).toBe(
      'sprint = 12 AND issuetype not in subTaskIssueTypes() ORDER BY rank',
    );
    expect(pullQuery({ epic: 'SHOP-1' })).toMatch(/^parent = SHOP-1 AND /);
    expect(() => pullQuery({ sprint: '12 OR project = HR' })).toThrow(ConfigError);
    expect(() => pullQuery({ epic: 'SHOP-1 OR 1=1' })).toThrow(ConfigError);
    expect(() => pullQuery({})).toThrow(/--sprint/);
    expect(() => pullQuery({ sprint: '1', epic: 'SHOP-1' })).toThrow(ConfigError);
  });
});

describe('aiqa jira pull', () => {
  it("writes each story in the sprint with the parser's criteria, reading only", async () => {
    server = await startReplay(loadRecordings(RECORDINGS));
    const root = tmp();
    const env = parseEnv({
      JIRA_BASE_URL: server.url,
      JIRA_EMAIL: 'tester@example.com',
      JIRA_API_TOKEN: 'fake-jira-token',
    });
    const out = await pullRequirements({ sprint: '12' }, env, root, {
      now: () => new Date('2026-12-18T10:00:00.000Z'),
    });
    expect(out).toContain(`Pulled 1 story into ${REQUIREMENTS_DIR}`);
    const [saved] = readRecords(root);
    expect(saved!.story).toMatchObject({ id: 'SHOP-12', title: 'Cart badge shows the number of items' });
    expect(saved!.criteria.length).toBeGreaterThan(0);
    expect(saved!.criteria[0]!.id).toBe('AC1');
    expect(server.unmatched).toEqual([]);
    expect(server.received.every((r) => r.method === 'GET')).toBe(true);
  });

  it('says what is missing before reaching Jira', async () => {
    await expect(pullRequirements({ sprint: '12' }, parseEnv({}), tmp())).rejects.toThrow(/JIRA_BASE_URL/);
  });
});

describe('the memory', () => {
  it('clears one story or all of them', () => {
    const root = tmp();
    const dir = path.join(root, REQUIREMENTS_DIR);
    fs.mkdirSync(dir, { recursive: true });
    for (const k of ['SHOP-12', 'SHOP-14']) fs.writeFileSync(path.join(dir, `${k}.json`), '{}');
    expect(clearRecords(root, 'SHOP-12')).toBe(1);
    expect(clearRecords(root)).toBe(1);
    expect(clearRecords(tmp())).toBe(0);
  });
});

describe('the check', () => {
  it("picks a criterion's domain words", () => {
    expect(keywords('Then the cart badge should show 2 items')).toEqual(['cart', 'badge', 'item']);
  });

  it('reads the added lines of each staged file', () => {
    const diff = [
      'diff --git a/src/cart.ts b/src/cart.ts',
      '--- a/src/cart.ts',
      '+++ b/src/cart.ts',
      '@@ -1,0 +2,2 @@',
      '+export const badge = (items: number) => items;',
      '+// cart',
      'diff --git a/old.ts b/old.ts',
      '--- a/old.ts',
      '+++ /dev/null',
      '-gone',
    ].join('\n');
    expect(stagedFromDiff(diff)).toEqual([
      { file: 'src/cart.ts', added: 'export const badge = (items: number) => items;\n// cart' },
    ]);
  });

  it('reports touched criteria and the ones with no test', () => {
    const findings = checkStaged(
      [record(['The cart badge shows the number of items', 'Checkout refuses an expired card'])],
      [{ file: 'src/cart.ts', added: 'function cartBadge(items) { return items.length }' }],
      [{ file: 'tests/payment.spec.ts', text: 'expired card is refused' }],
    );
    expect(findings).toEqual([expect.objectContaining({ id: 'AC1', touchedBy: ['src/cart.ts'], tests: [] })]);
    const report = formatCheck(findings);
    expect(report).toContain('touches 1 acceptance criterion, 1 with no test found.');
    expect(report).toContain('SHOP-12 AC1 The cart badge shows the number of items');
    expect(report).toContain('the commit goes ahead');
    expect(formatCheck([])).toBe('');
  });

  it('finds the test that holds the same words', () => {
    const [f] = checkStaged(
      [record(['The cart badge shows the number of items'])],
      [{ file: 'src/cart.ts', added: 'cart badge' }],
      [{ file: 'tests/cart.spec.ts', text: "test('badge counts cart items', ...)" }],
    );
    expect(f!.tests).toEqual(['tests/cart.spec.ts']);
    expect(formatCheck([f!])).toContain('each with a test');
  });

  it('runs on a real repository, and the hook marker turns it on and off', () => {
    const root = tmp();
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd: root,
        encoding: 'utf8',
      });
    git('init', '-q');
    expect(checkRepository(root)).toBe('');
    fs.mkdirSync(path.join(root, REQUIREMENTS_DIR), { recursive: true });
    fs.writeFileSync(
      path.join(root, REQUIREMENTS_DIR, 'SHOP-12.json'),
      JSON.stringify(record(['The cart badge shows the number of items'])),
    );
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(
      path.join(root, 'src', 'cart.ts'),
      'export const cartBadge = (items: string[]) => items.length;\n',
    );
    git('add', 'src/cart.ts');
    expect(checkRepository(root)).toContain('SHOP-12 AC1');

    expect(setHook(root, true)).toContain('on');
    expect(fs.existsSync(path.join(root, HOOK_MARKER))).toBe(true);
    setHook(root, false);
    expect(fs.existsSync(path.join(root, HOOK_MARKER))).toBe(false);
  });
});

describe('writeRecord', () => {
  it('writes only under a plain issue key, whatever Jira answered', () => {
    const root = tmp();
    const bad = { ...record(['x']), story: { ...record(['x']).story, id: '../../outside' } };
    expect(() => writeRecord(root, bad)).toThrow(ConfigError);
    expect(fs.existsSync(path.join(root, 'outside.json'))).toBe(false);
    expect(writeRecord(root, record(['x']))).toBe(path.join(REQUIREMENTS_DIR, 'SHOP-12.json'));
  });
});
