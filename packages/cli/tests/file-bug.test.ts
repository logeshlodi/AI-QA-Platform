// Unit tests for filing a bug report in Jira, against recorded Jira answers.
import type { BugReport } from '@aiqa/ai-agents';
import { loadRecordings, startReplay, type ReplayServer } from '@aiqa/integrations';
import { ConfigError, parseEnv } from '@aiqa/shared';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  bugDraftOf,
  bugTracker,
  evidenceOf,
  fileBugReport,
  filedIssue,
  readReportData,
  reportDataFileOf,
  runBugFiler,
  saveReportData,
} from '../src/commands/file-bug';

const RECORDINGS = path.resolve(__dirname, '..', '..', 'integrations', 'recordings', 'jira');
let server: ReplayServer | undefined;
let root = '';
let reportFile = '';

const report = (): BugReport => ({
  title: 'Cart badge stays at 0 after adding an item',
  severity: 'blocker',
  summary: 'Adding the backpack leaves the cart badge at 0; support said to write to qa.lead@example.com.',
  steps: ['Open the inventory page', 'Add the backpack to the cart'],
  expected: 'The badge shows 1',
  actual: 'The badge shows 0',
  test: { file: 'tests/cart.spec.ts', title: 'adds an item', project: 'chromium' },
  runId: 'run-42',
  error: 'expect(locator).toHaveText(expected)\nExpected: "1"\nReceived: "0"',
  evidence: { trace: 'test-results/cart/trace.zip', screenshot: 'test-results/cart/missing.png' },
  triage: { reason: 'The page answered with the wrong count.', evidence: ['badge text 0'] },
  source: 'rules',
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(tmpdir(), 'aiqa-file-bug-'));
  fs.mkdirSync(path.join(root, 'test-results', 'cart'), { recursive: true });
  fs.writeFileSync(path.join(root, 'test-results', 'cart', 'trace.zip'), 'not really a zip');
  fs.mkdirSync(path.join(root, '.aiqa', 'bugs'), { recursive: true });
  reportFile = path.join(root, '.aiqa', 'bugs', '2026-12-18-cart-badge.md');
  fs.writeFileSync(reportFile, '# Cart badge stays at 0 after adding an item\n');
});

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function env() {
  server = await startReplay(loadRecordings(RECORDINGS));
  return parseEnv({
    JIRA_BASE_URL: server.url,
    JIRA_EMAIL: 'tester@example.com',
    JIRA_API_TOKEN: 'fake-jira-token',
  });
}

describe('bugDraftOf', () => {
  it('maps severity, masks personal data and attaches only the evidence that exists', () => {
    const attachments = evidenceOf(report(), root);
    expect(attachments.map((a) => [a.fileName, a.contentType])).toEqual([['trace.zip', 'application/zip']]);
    const draft = bugDraftOf(report(), attachments, 'SHOP-12');
    expect(draft.severity).toBe('critical');
    expect(draft.storyKey).toBe('SHOP-12');
    expect(draft.description).not.toContain('qa.lead@example.com');
    expect(draft.description).toContain('Test: tests/cart.spec.ts › adds an item (chromium)');
    expect(draft.labels).toEqual(['aiqa', 'bug-agent']);
  });
});

describe('fileBugReport', () => {
  it('prints the requests as a dry run and records nothing', async () => {
    const tracker = bugTracker({ tracker: 'jira', story: 'SHOP-12' }, await env());
    const out = await fileBugReport(tracker, report(), reportFile, {
      root,
      tracker: 'jira',
      story: 'SHOP-12',
    });
    expect(out).toMatch(/^Dry run, nothing sent to jira/);
    expect(out).toContain('trace.zip');
    expect(out).not.toContain('fake-jira-token');
    expect(filedIssue(reportFile)).toBeUndefined();
    expect(server!.received).toHaveLength(0);
  });

  it('files the bug with --send, records its key beside the report, and never files it twice', async () => {
    const tracker = bugTracker({ tracker: 'jira', story: 'SHOP-12', send: true }, await env());
    const options = { root, tracker: 'jira', story: 'SHOP-12', now: new Date('2026-12-18T10:00:00Z') };
    const out = await fileBugReport(tracker, report(), reportFile, options);
    expect(out).toBe(`filed as SHOP-20: ${server!.url}/browse/SHOP-20`);
    expect(filedIssue(reportFile)).toEqual({
      tracker: 'jira',
      key: 'SHOP-20',
      url: `${server!.url}/browse/SHOP-20`,
      filedAt: '2026-12-18T10:00:00.000Z',
    });
    expect(server!.received.map((r) => r.recording)).toEqual([
      'create a bug',
      'attach evidence to the bug',
      'link the bug to its story',
    ]);
    const again = await fileBugReport(tracker, report(), reportFile, options);
    expect(again).toMatch(/^already filed as SHOP-20/);
    expect(server!.received).toHaveLength(3);
  });

  it('files a report written earlier from the data kept beside it', () => {
    saveReportData(reportFile, report());
    expect(readReportData(reportFile).title).toBe(report().title);
    expect(() => readReportData(path.join(root, 'other.md'))).toThrow(ConfigError);
  });
});

describe('runBugFiler (the orchestrated run)', () => {
  const runFolder = () => {
    const folder = path.join(root, '.aiqa', 'runs', 'story-cart');
    fs.mkdirSync(path.join(folder, 'bugs'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'bugs', 'cart-badge.md'), '# Cart badge\n');
    return folder;
  };

  it('keeps the plan on a dry run and files nothing', async () => {
    const folder = runFolder();
    const planned: string[] = [];
    const file = runBugFiler(bugTracker({ tracker: 'jira', project: 'SHOP' }, await env()), {
      folder,
      root,
      tracker: 'jira',
      planned,
    });
    expect(await file(report(), 'bugs/cart-badge.md')).toBeUndefined();
    expect(planned[0]).toMatch(/^bugs\/cart-badge\.md:\nDry run, nothing sent to jira/);
    expect(server!.received).toHaveLength(0);
  });

  it('saves the report data and files it with --send', async () => {
    const folder = runFolder();
    const tracker = bugTracker({ tracker: 'jira', project: 'SHOP', send: true }, await env());
    const file = runBugFiler(tracker, { folder, root, tracker: 'jira' });
    expect(await file(report(), 'bugs/cart-badge.md')).toEqual({
      key: 'SHOP-20',
      url: `${server!.url}/browse/SHOP-20`,
    });
    expect(fs.existsSync(reportDataFileOf(path.join(folder, 'bugs', 'cart-badge.md')))).toBe(true);
    await expect(file(report(), undefined)).rejects.toThrow('nothing to file');
  });
});

describe('bugTracker', () => {
  it('says what to set up, and needs a Jira project', () => {
    expect(() => bugTracker({ tracker: 'azure' }, parseEnv({}))).toThrow(/AZURE_BOARDS_URL/);
    expect(() => bugTracker({ tracker: 'github' }, parseEnv({}))).toThrow(ConfigError);
    const jira = parseEnv({
      JIRA_BASE_URL: 'https://shop.atlassian.net',
      JIRA_EMAIL: 'tester@example.com',
      JIRA_API_TOKEN: 'fake-jira-token',
    });
    expect(() => bugTracker({ tracker: 'jira' }, jira)).toThrow(/--project/);
    expect(bugTracker({ tracker: 'jira', project: 'SHOP' }, jira).name).toBe('jira');
  });
});
