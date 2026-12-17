// The evidence pack and approval for `aiqa automate` (Phase 11, Sprint A4): the pack is written beside
// the test case, and approval writes a patch git can apply and commits the spec alone on a new local
// branch. It refuses a pack that is not ready and a spec edited after its review. Real git, in a
// temporary repository.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertionMap,
  type EvidencePack,
  newFileDiff,
  readTestCases,
  reviewGeneratedSpec,
} from '@aiqa/ai-agents';
import { approveAutomation, readForApproval, writeEvidence } from '../src/commands/automate-approve';

const CASE = readTestCases(`Title: Add a backpack to the cart
ID: SD-101

Steps:
1. Add Sauce Labs Backpack to the cart -> the cart badge shows 1`)[0]!;

const CODE = `import { expect, test } from '../../../src/fixtures';

test.use({ targetName: 'saucedemo' });

test('a shopper adds the backpack to the cart', async ({ loginFlow, inventoryPage }) => {
  await loginFlow.loginAs('standard');
  await test.step('1. Add Sauce Labs Backpack to the cart', async () => {
    await inventoryPage.addToCart('Sauce Labs Backpack');
    await expect(inventoryPage.cartBadge).toHaveText('1');
  });
});
`;

const FILE = 'pkg/tests/generated/automate/sd-101.spec.ts';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-automate-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@aiqa.test');
  git(dir, 'config', 'user.name', 'Test');
  // Keep LF on Windows too: a machine with core.autocrlf=true would otherwise check the applied
  // spec out with CRLF, and the byte-for-byte comparison below would fail.
  git(dir, 'config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(dir, 'other.txt'), 'x\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

/** A case folder with its spec and evidence pack, as `aiqa automate --generate --run` leaves it. */
async function reviewedCase(dir: string, run: EvidencePack['run']) {
  const folder = path.join(dir, '.aiqa/automate/SD-101');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'spec.ts'), CODE);
  const record = writeEvidence(
    folder,
    {
      testCase: CASE,
      file: FILE,
      map: assertionMap(CASE, CODE),
      run,
      review: await reviewGeneratedSpec(CASE, FILE, CODE),
      diff: newFileDiff(FILE, CODE),
    },
    CODE,
  );
  return { folder, record };
}

const passed: EvidencePack['run'] = {
  status: 'passed',
  reason: 'It passed on try 1.',
  tries: [{ n: 1, status: 'passed', action: 'done', evidence: { trace: 'runs/try-1/trace.zip' } }],
};

describe('the evidence pack and approval', { timeout: 30_000 }, () => {
  it('writes the pack, the record and the patch beside the test case', async () => {
    const { folder, record } = await reviewedCase(repo(), passed);
    expect(record).toMatchObject({ id: 'SD-101', file: FILE, ready: true, run: 'passed', scoredBy: 'rules' });
    expect(fs.readFileSync(path.join(folder, 'evidence.md'), 'utf8')).toContain(
      'To approve: `pnpm aiqa automate-approve SD-101`',
    );
    expect(fs.readFileSync(path.join(folder, 'spec.patch'), 'utf8')).toContain(`+++ b/${FILE}`);
  });

  it('writes a patch git applies, and no branch, with --patch-only', async () => {
    const dir = repo();
    const { folder } = await reviewedCase(dir, passed);
    const approval = approveAutomation(dir, folder, { branch: false });
    expect(approval.branch).toBeUndefined();
    expect(fs.readFileSync(approval.descriptionFile, 'utf8')).toMatch(
      /^# test\(automate\): add the spec for test case SD-101/,
    );
    git(dir, 'apply', approval.patchFile);
    expect(fs.readFileSync(path.join(dir, FILE), 'utf8')).toBe(CODE);
    expect(git(dir, 'branch', '--show-current')).toBe('main');
  });

  it('commits the spec alone on a new local branch', async () => {
    const dir = repo();
    const { folder } = await reviewedCase(dir, passed);
    fs.writeFileSync(path.join(dir, 'other.txt'), 'changed\n');
    const approval = approveAutomation(dir, folder, { branch: true });
    expect(approval.branch).toBe('automate/sd-101');
    expect(git(dir, 'branch', '--show-current')).toBe('automate/sd-101');
    expect(git(dir, 'show', '--name-only', '--format=', 'HEAD')).toBe(FILE);
    for (const line of git(dir, 'log', '-1', '--format=%B').split('\n'))
      expect(line.length).toBeLessThanOrEqual(100);
  });

  it('refuses a pack that is not ready, saying why', async () => {
    const { folder } = await reviewedCase(repo(), undefined);
    expect(() => readForApproval(folder)).toThrow(
      'SD-101 is not ready to approve. The spec has not been run: run it with --run first.',
    );
  });

  it('refuses a spec edited after its review, and a spec already in place', async () => {
    const dir = repo();
    const { folder } = await reviewedCase(dir, passed);
    fs.mkdirSync(path.dirname(path.join(dir, FILE)), { recursive: true });
    fs.writeFileSync(path.join(dir, FILE), '// already here\n');
    expect(() => approveAutomation(dir, folder, { branch: true })).toThrow(`${FILE} already exists`);
    fs.appendFileSync(path.join(folder, 'spec.ts'), '// a hand edit\n');
    expect(() => readForApproval(folder)).toThrow('changed after its evidence pack was written');
  });

  it('leaves no spec behind when the branch cannot be made', async () => {
    const dir = repo();
    const { folder } = await reviewedCase(dir, passed);
    git(dir, 'branch', 'automate/sd-101');
    expect(() => approveAutomation(dir, folder, { branch: true })).toThrow();
    expect(fs.existsSync(path.join(dir, FILE))).toBe(false);
    expect(git(dir, 'branch', '--show-current')).toBe('main');
  });

  it('names the command to run when there is no reviewed spec', () => {
    const folder = path.join(repo(), '.aiqa/automate/NOPE');
    expect(() => readForApproval(folder)).toThrow('There is no reviewed spec for NOPE');
  });
});
