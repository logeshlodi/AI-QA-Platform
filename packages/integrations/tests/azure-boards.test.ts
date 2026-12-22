// Unit tests for the Azure Boards tracker, reading and writing against recorded answers.
import { ConfigError, parseEnv } from '@aiqa/shared';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  AzureBoardsTracker,
  IntegrationHttpError,
  allowedHosts,
  checkedTracker,
  formatDryRun,
  integrationSettings,
  loadRecordings,
  startReplay,
  type AzureBoardsOptions,
  type BugDraft,
  type ReplayServer,
} from '../src';

const RECORDINGS = path.join(__dirname, '..', 'recordings', 'azure-boards');
const PROJECT = '/fabrikam/Fabrikam-Fiber-Git';
let server: ReplayServer | undefined;
let trace = '';

beforeAll(() => {
  const dir = mkdtempSync(path.join(tmpdir(), 'aiqa-azure-'));
  trace = path.join(dir, 'trace.zip');
  writeFileSync(trace, 'not really a zip');
});

afterEach(async () => {
  await server?.close();
  server = undefined;
});

function settingsFor(url: string) {
  return integrationSettings(
    parseEnv({ AZURE_BOARDS_URL: url, AZURE_BOARDS_TOKEN: 'fake-azure-boards-token' }),
  );
}

async function boards(options: Partial<AzureBoardsOptions> = {}) {
  server = await startReplay(loadRecordings(RECORDINGS));
  const settings = settingsFor(`${server.url}${PROJECT}`);
  return new AzureBoardsTracker(settings['azure-boards']!, {
    allowedHosts: allowedHosts(settings),
    ...options,
  });
}

const bug = (): BugDraft => ({
  title: 'Cart badge stays at 0 after adding an item',
  description: 'Found by the regression run on Chrome.',
  stepsToReproduce: ['Open the inventory page', 'Add the backpack to the cart'],
  expected: 'The badge shows 1',
  actual: 'The badge shows 0',
  severity: 'critical',
  labels: ['aiqa', 'regression'],
  attachments: [{ fileName: 'trace.zip', contentType: 'application/zip', path: trace }],
  storyKey: '12',
});

type Op = { op: string; path: string; value: unknown };

describe('AzureBoardsTracker reads', () => {
  it('reads a user story and its acceptance criteria field', async () => {
    const story = await (await boards()).readStory('12');
    expect(story).toEqual({
      key: '12',
      title: 'Cart badge shows the number of items',
      description: 'As a shopper I want the cart badge to count my items, so that I know what I am buying.',
      acceptanceCriteria: [
        'Adding an item raises the badge by one',
        'Removing the last item hides the badge',
      ],
      status: 'Active',
      url: `${server!.url}${PROJECT}/_workitems/edit/12`,
    });
    // A personal access token goes in Basic auth with an empty user name.
    const auth = server!.received[0]?.headers.authorization ?? '';
    expect(Buffer.from(auth.replace(/^Basic /, ''), 'base64').toString()).toBe(':fake-azure-boards-token');
  });

  it('falls back to criteria under a heading in the description, keeping each scenario whole', async () => {
    const story = await (await boards()).readStory('14');
    expect(story.acceptanceCriteria).toEqual([
      'Scenario: UK address\nGiven a UK shipping address\nThen the postcode is required',
      'Scenario: address abroad\nGiven a shipping address in France\nThen the postcode is optional',
    ]);
  });

  it('reads whether a work item is resolved from its state', async () => {
    const tracker = await boards();
    await expect(tracker.issueState('12')).resolves.toEqual({ key: '12', status: 'Active', resolved: false });
    await expect(tracker.issueState('9')).resolves.toEqual({ key: '9', status: 'Closed', resolved: true });
  });

  it("names Azure Boards and the status when a work item can't be read", async () => {
    await expect((await boards()).readStory('404')).rejects.toThrow(IntegrationHttpError);
  });

  it('needs the project in the URL', () => {
    const settings = settingsFor('https://dev.azure.com/fabrikam');
    expect(
      () => new AzureBoardsTracker(settings['azure-boards']!, { allowedHosts: allowedHosts(settings) }),
    ).toThrow(ConfigError);
  });
});

describe('AzureBoardsTracker writes', () => {
  it('returns a bug as a dry run, with the upload and attachment that would follow', async () => {
    const outcome = await (await boards()).createBug(bug());
    expect(outcome.sent).toBe(false);
    if (outcome.sent) return;
    expect(server!.received).toEqual([]);
    expect(outcome.request.headers['content-type']).toBe('application/json-patch+json');
    const ops = outcome.request.body as Op[];
    expect(ops).toEqual(
      expect.arrayContaining([
        { op: 'add', path: '/fields/System.Title', value: 'Cart badge stays at 0 after adding an item' },
        { op: 'add', path: '/fields/Microsoft.VSTS.Common.Severity', value: '1 - Critical' },
        { op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: 1 },
        { op: 'add', path: '/fields/System.Tags', value: 'aiqa; regression' },
        {
          op: 'add',
          path: '/relations/-',
          value: { rel: 'System.LinkTypes.Related', url: `${server!.url}/fabrikam/_apis/wit/workItems/12` },
        },
      ]),
    );
    const repro = ops.find((o) => o.path === '/fields/Microsoft.VSTS.TCM.ReproSteps')?.value;
    expect(repro).toContain('<h2>Steps to reproduce</h2><ol><li>Open the inventory page</li>');
    expect(outcome.request.followedBy?.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual([
      `POST ${PROJECT}/_apis/wit/attachments`,
      `PATCH ${PROJECT}/_apis/wit/workitems/NEW`,
    ]);
    const printed = formatDryRun(outcome.request);
    expect(printed).toContain('Files: trace.zip');
    expect(printed).not.toContain('fake-azure-boards-token');
  });

  it('files the bug with its story link, uploads the evidence and attaches it when sent', async () => {
    const outcome = await (await boards({ send: true })).createBug(bug());
    expect(outcome).toEqual({
      sent: true,
      status: 200,
      data: { key: '20', url: `${server!.url}${PROJECT}/_workitems/edit/20` },
    });
    expect(server!.received.map((r) => r.recording)).toEqual([
      'create a bug linked to its story',
      'upload evidence',
      'attach the evidence to the bug',
    ]);
    const [, uploaded, attached] = server!.received;
    expect(uploaded?.headers['content-type']).toBe('application/octet-stream');
    expect(uploaded?.body).toBe('not really a zip');
    expect(JSON.parse(attached!.body)).toEqual([
      {
        op: 'add',
        path: '/relations/-',
        value: {
          rel: 'AttachedFile',
          url: 'https://dev.azure.com/fabrikam/_apis/wit/attachments/a5cedde4-2dd5-4fcf-befe-fd0977dd3433?fileName=trace.zip',
          attributes: { comment: 'Evidence from aiqa' },
        },
      },
    ]);
  });

  it('leaves Severity and Priority out for processes without them', async () => {
    const outcome = await (await boards({ severity: false })).createBug(bug());
    const paths = outcome.sent ? [] : (outcome.request.body as Op[]).map((o) => o.path);
    expect(paths).not.toContain('/fields/Microsoft.VSTS.Common.Severity');
    expect(paths).toContain('/fields/System.Title');
  });

  it('says the bug exists when the upload fails, so nobody files it twice', async () => {
    const tracker = await boards({ send: true });
    const draft = { ...bug(), attachments: [{ ...bug().attachments![0]!, fileName: 'screenshot.png' }] };
    await expect(tracker.createBug(draft)).rejects.toThrow(/azure-boards: created work item 20, but/);
  });

  it('links a bug to a story', async () => {
    await expect((await boards({ send: true })).linkToStory('21', '12')).resolves.toEqual({
      sent: true,
      status: 200,
      data: undefined,
    });
  });

  it('comments as escaped HTML', async () => {
    const tracker = await boards({ send: true });
    await tracker.addComment('12', 'Run 41 passed on Chrome.');
    expect(JSON.parse(server!.received[0]!.body)).toEqual({ text: '<p>Run 41 passed on Chrome.</p>' });
  });

  it('works behind checkedTracker, which refuses a bad id before Azure Boards is asked', async () => {
    const tracker = checkedTracker(await boards());
    await expect(tracker.issueState('twelve')).rejects.toThrow();
    expect(server!.received).toEqual([]);
  });
});
