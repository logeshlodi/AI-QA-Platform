import { ConfigError, parseEnv } from '@aiqa/shared';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  IntegrationHttpError,
  JiraTracker,
  acceptanceCriteriaFrom,
  allowedHosts,
  checkedTracker,
  formatDryRun,
  integrationSettings,
  loadRecordings,
  startReplay,
  type BugDraft,
  type JiraOptions,
  type ReplayServer,
} from '../src';

const RECORDINGS = path.join(__dirname, '..', 'recordings', 'jira');
let server: ReplayServer | undefined;
let trace = '';

beforeAll(() => {
  const dir = mkdtempSync(path.join(tmpdir(), 'aiqa-jira-'));
  trace = path.join(dir, 'trace.zip');
  writeFileSync(trace, 'not really a zip');
});

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function jira(options: Partial<JiraOptions> = {}) {
  server = await startReplay(loadRecordings(RECORDINGS));
  const settings = integrationSettings(
    parseEnv({
      JIRA_BASE_URL: server.url,
      JIRA_EMAIL: 'tester@example.com',
      JIRA_API_TOKEN: 'fake-jira-token',
    }),
  );
  return new JiraTracker(settings.jira!, {
    allowedHosts: allowedHosts(settings),
    project: 'SHOP',
    ...options,
  });
}

const bug = (): BugDraft => ({
  title: 'Cart badge stays at 0 after adding an item',
  description: 'Found by the regression run on Chrome.',
  stepsToReproduce: ['Open the inventory page', 'Add the backpack to the cart'],
  expected: 'The badge shows 1',
  actual: 'The badge shows 0',
  severity: 'major',
  labels: ['aiqa'],
  attachments: [{ fileName: 'trace.zip', contentType: 'application/zip', path: trace }],
  storyKey: 'SHOP-12',
});

describe('JiraTracker reads', () => {
  it('reads a story and takes its criteria from the list under the heading', async () => {
    const story = await (await jira()).readStory('SHOP-12');
    expect(story).toEqual({
      key: 'SHOP-12',
      title: 'Cart badge shows the number of items',
      description: expect.stringContaining('As a shopper') as string,
      acceptanceCriteria: [
        'Adding an item raises the badge by one',
        'Removing the last item hides the badge',
      ],
      status: 'In Progress',
      url: `${server!.url}/browse/SHOP-12`,
    });
    expect(server!.received[0]?.headers.authorization).toMatch(/^Basic /);
  });

  it('keeps each Gherkin scenario whole', async () => {
    const story = await (await jira()).readStory('SHOP-14');
    expect(story.acceptanceCriteria).toEqual([
      'Scenario: UK address\nGiven a UK shipping address\nThen the postcode is required',
      'Scenario: address abroad\nGiven a shipping address in France\nThen the postcode is optional',
    ]);
  });

  it('reads criteria from a custom field when the site keeps them there', async () => {
    const story = await (await jira({ acceptanceCriteriaField: 'customfield_10035' })).readStory('SHOP-15');
    expect(story.acceptanceCriteria).toEqual([
      'Low to high puts the cheapest first',
      'High to low puts the dearest first',
    ]);
  });

  it('reads whether an issue is resolved from its status category', async () => {
    const tracker = await jira();
    await expect(tracker.issueState('SHOP-12')).resolves.toEqual({
      key: 'SHOP-12',
      status: 'In Progress',
      resolved: false,
    });
    await expect(tracker.issueState('SHOP-9')).resolves.toEqual({
      key: 'SHOP-9',
      status: 'Done',
      resolved: true,
    });
  });

  it("names Jira and the status when an issue can't be read", async () => {
    const read = (await jira()).readStory('SHOP-404');
    await expect(read).rejects.toThrow(IntegrationHttpError);
    await expect(read).rejects.toThrow(/jira: GET \/rest\/api\/3\/issue\/SHOP-404 answered 404/);
  });
});

describe('JiraTracker writes', () => {
  it('returns a bug as a dry run, with the attachment and the link that would follow', async () => {
    const outcome = await (await jira()).createBug(bug());
    expect(outcome.sent).toBe(false);
    if (outcome.sent) return;
    expect(server!.received).toEqual([]);
    const fields = (outcome.request.body as { fields: Record<string, unknown> }).fields;
    expect(fields).toMatchObject({
      project: { key: 'SHOP' },
      issuetype: { name: 'Bug' },
      summary: 'Cart badge stays at 0 after adding an item',
      labels: ['aiqa'],
      priority: { name: 'High' },
    });
    expect(outcome.request.followedBy?.map((r) => r.url)).toEqual([
      `${server!.url}/rest/api/3/issue/NEW/attachments`,
      `${server!.url}/rest/api/3/issueLink`,
    ]);
    const printed = formatDryRun(outcome.request);
    expect(printed).toContain('Files: trace.zip');
    expect(printed).toContain('Steps to reproduce');
    expect(printed).not.toContain('fake-jira-token');
  });

  it('files the bug, attaches the evidence and links it to the story when sent', async () => {
    const outcome = await (await jira({ send: true })).createBug(bug());
    expect(outcome).toEqual({
      sent: true,
      status: 201,
      data: { key: 'SHOP-20', url: `${server!.url}/browse/SHOP-20` },
    });
    expect(server!.received.map((r) => r.recording)).toEqual([
      'create a bug',
      'attach evidence to the bug',
      'link the bug to its story',
    ]);
    const [created, attached, linked] = server!.received;
    expect(JSON.parse(created!.body)).toMatchObject({
      fields: { description: { type: 'doc', version: 1 } },
    });
    expect(attached?.headers['x-atlassian-token']).toBe('no-check');
    expect(attached?.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    expect(attached?.body).toContain('filename="trace.zip"');
    expect(JSON.parse(linked!.body)).toEqual({
      type: { name: 'Relates' },
      inwardIssue: { key: 'SHOP-20' },
      outwardIssue: { key: 'SHOP-12' },
    });
  });

  it('leaves priority out for projects that refuse it', async () => {
    const outcome = await (await jira({ priority: false })).createBug(bug());
    expect(outcome.sent ? undefined : (outcome.request.body as { fields: object }).fields).not.toHaveProperty(
      'priority',
    );
  });

  it('says the bug exists when a later step fails, so nobody files it twice', async () => {
    const tracker = await jira({ send: true, linkType: 'Blocks' });
    const draft = { ...bug(), attachments: [], storyKey: 'SHOP-99' };
    // No recording answers a link to SHOP-99, so the replay server refuses it.
    await expect(tracker.createBug(draft)).rejects.toThrow(/jira: created SHOP-20, but/);
  });

  it('needs a project to file a bug in', async () => {
    await expect((await jira({ project: undefined })).createBug(bug())).rejects.toThrow(ConfigError);
  });

  it('comments in ADF, and only when sent', async () => {
    const tracker = await jira({ send: true });
    await expect(tracker.addComment('SHOP-12', 'Run 41 passed on Chrome.')).resolves.toEqual({
      sent: true,
      status: 201,
      data: undefined,
    });
    expect(JSON.parse(server!.received[0]!.body)).toEqual({
      body: {
        type: 'doc',
        version: 1,
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Run 41 passed on Chrome.' }] }],
      },
    });
  });

  it('works behind checkedTracker, which refuses a bad key before Jira is asked', async () => {
    const tracker = checkedTracker(await jira());
    await expect(tracker.readStory('not a key')).rejects.toThrow();
    expect(server!.received).toEqual([]);
  });
});

describe('acceptanceCriteriaFrom', () => {
  it('finds nothing when the story has no criteria heading', () => {
    expect(acceptanceCriteriaFrom('Just a description.\n\n- a list that is not criteria')).toEqual([]);
  });

  it('stops at the next heading', () => {
    expect(
      acceptanceCriteriaFrom('## Acceptance criteria\n\n- one\n- two\n\n## Notes\n\n- not a criterion'),
    ).toEqual(['one', 'two']);
  });
});
