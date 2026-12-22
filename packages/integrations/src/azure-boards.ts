// The Azure Boards tracker: reads work items and files bugs through the Azure DevOps REST API.
import { ConfigError } from '@aiqa/shared';
import { z } from 'zod';
import { acceptanceCriteriaFrom, bugText, splitCriteria } from './criteria';
import { htmlToText, textToHtml } from './html';
import {
  IntegrationClient,
  type ClientOptions,
  type IntegrationRequest,
  type Outcome,
  type PlannedRequest,
} from './http';
import type { ServiceSettings } from './settings';
import {
  bugDraftSchema,
  type BugDraft,
  type IssueRef,
  type IssueState,
  type Story,
  type TrackerAdapter,
} from './tracker';

/**
 * Azure Boards through the work item tracking REST API (7.1): read a User Story (or any work item),
 * file a Bug with its evidence attached, link it to the story, comment, and read a work item's state.
 * `AZURE_BOARDS_URL` is the project's URL (https://dev.azure.com/your-org/your-project). Rich text is
 * HTML (`html.ts`). Writes are dry runs unless the tracker was made with send on.
 */
export interface AzureBoardsOptions extends Omit<ClientOptions, 'send'> {
  /** true sends writes; false (the default) returns them as dry runs. */
  send?: boolean;
  /** The work item type a bug is filed as; the Basic process has Issue instead of Bug. */
  bugType?: string;
  /** Set Severity and Priority from the bug's severity; off for processes without those fields. */
  severity?: boolean;
  /** The link from a bug to its story. */
  linkType?: string;
  /** States that count as resolved (the Agile, Scrum, CMMI and Basic processes' closing states). */
  resolvedStates?: readonly string[];
}

const API_VERSION = '7.1';
const COMMENTS_VERSION = '7.1-preview.4';
const JSON_PATCH = { 'content-type': 'application/json-patch+json' };

const SEVERITY = {
  critical: ['1 - Critical', 1],
  major: ['2 - High', 2],
  minor: ['3 - Medium', 3],
  trivial: ['4 - Low', 4],
} as const satisfies Record<z.output<typeof bugDraftSchema>['severity'], readonly [string, number]>;

const RESOLVED = ['Done', 'Closed', 'Resolved', 'Removed', 'Completed'];

const FIELD = {
  title: 'System.Title',
  description: 'System.Description',
  state: 'System.State',
  criteria: 'Microsoft.VSTS.Common.AcceptanceCriteria',
  repro: 'Microsoft.VSTS.TCM.ReproSteps',
  severity: 'Microsoft.VSTS.Common.Severity',
  priority: 'Microsoft.VSTS.Common.Priority',
  tags: 'System.Tags',
} as const;

const workItemSchema = z.object({
  id: z.number().int(),
  fields: z.record(z.string(), z.unknown()),
});
const attachmentSchema = z.object({ id: z.string(), url: z.url() });
const nothing = z.unknown();

type PatchOp = { op: 'add'; path: string; value: unknown };

export class AzureBoardsTracker implements TrackerAdapter {
  readonly name = 'azure-boards';
  private readonly client: IntegrationClient;
  private readonly project: URL;

  constructor(
    settings: ServiceSettings,
    private readonly options: AzureBoardsOptions,
  ) {
    if (settings.name !== 'azure-boards')
      throw new ConfigError(`AzureBoardsTracker needs the azure-boards settings, not ${settings.name}.`);
    const segments = settings.baseUrl.pathname.split('/').filter(Boolean);
    if (segments.length < 2)
      throw new ConfigError(
        'azure-boards: AZURE_BOARDS_URL must name the organisation and the project (https://dev.azure.com/org/project).',
      );
    this.project = settings.baseUrl;
    this.client = new IntegrationClient(settings, options);
  }

  /** The organisation-level URL Azure Boards uses for a work item in a relation. */
  private workItemUrl(id: string): string {
    const org = new URL(this.project);
    org.pathname = this.project.pathname.split('/').filter(Boolean).slice(0, -1).join('/');
    return `${org.toString().replace(/\/$/, '')}/_apis/wit/workItems/${id}`;
  }

  private edit(id: string | number): string {
    return `${this.project.toString().replace(/\/$/, '')}/_workitems/edit/${id}`;
  }

  private async read(id: string, fields: string[]) {
    const outcome = await this.client.request(
      {
        method: 'GET',
        path: `/_apis/wit/workitems/${encodeURIComponent(id)}`,
        query: { fields: fields.join(','), 'api-version': API_VERSION },
      },
      workItemSchema,
    );
    if (!outcome.sent) throw new Error('azure-boards: a read is always sent');
    return outcome.data;
  }

  async readStory(id: string): Promise<Story> {
    const item = await this.read(id, [FIELD.title, FIELD.description, FIELD.state, FIELD.criteria]);
    const description = htmlToText(stringField(item.fields[FIELD.description]));
    const criteria = splitCriteria(htmlToText(stringField(item.fields[FIELD.criteria])));
    return {
      key: String(item.id),
      title: stringField(item.fields[FIELD.title]) || String(item.id),
      description,
      acceptanceCriteria: criteria.length ? criteria : acceptanceCriteriaFrom(description),
      status: stringField(item.fields[FIELD.state]) || 'Unknown',
      url: this.edit(item.id),
    };
  }

  private relation(id: string): PatchOp {
    return {
      op: 'add',
      path: '/relations/-',
      value: { rel: this.options.linkType ?? 'System.LinkTypes.Related', url: this.workItemUrl(id) },
    };
  }

  private patch(id: string, ops: PatchOp[]): IntegrationRequest {
    return {
      method: 'PATCH',
      path: `/_apis/wit/workitems/${encodeURIComponent(id)}`,
      query: { 'api-version': API_VERSION },
      headers: JSON_PATCH,
      body: ops,
    };
  }

  /** The new bug's fields, and its story link, so a bug is never filed without it. */
  private bugFields(bug: z.output<typeof bugDraftSchema>): PatchOp[] {
    const field = (name: string, value: unknown): PatchOp => ({ op: 'add', path: `/fields/${name}`, value });
    const [severity, priority] = SEVERITY[bug.severity];
    const ops = [field(FIELD.title, bug.title), field(FIELD.repro, textToHtml(bugText(bug)))];
    if (this.options.severity !== false)
      ops.push(field(FIELD.severity, severity), field(FIELD.priority, priority));
    if (bug.labels.length) ops.push(field(FIELD.tags, bug.labels.join('; ')));
    if (bug.storyKey) ops.push(this.relation(bug.storyKey));
    return ops;
  }

  async createBug(draft: BugDraft): Promise<Outcome<IssueRef>> {
    const bug = bugDraftSchema.parse(draft);
    const ops = this.bugFields(bug);
    const create: IntegrationRequest = {
      method: 'POST',
      path: `/_apis/wit/workitems/$${encodeURIComponent(this.options.bugType ?? 'Bug')}`,
      query: { 'api-version': API_VERSION },
      headers: JSON_PATCH,
      body: ops,
    };
    const upload = (file: (typeof bug.attachments)[number]): IntegrationRequest => ({
      method: 'POST',
      path: '/_apis/wit/attachments',
      query: { fileName: file.fileName, 'api-version': API_VERSION },
      upload: { ...file, contentType: 'application/octet-stream' },
    });

    if (!this.options.send) {
      const followedBy: PlannedRequest[] = bug.attachments.map((file) => this.client.plan(upload(file)));
      const placeholders = bug.attachments.map((file) => attached(`(the uploaded ${file.fileName})`));
      if (placeholders.length) followedBy.push(this.client.plan(this.patch('NEW', placeholders)));
      return {
        sent: false,
        request: { ...this.client.plan(create), ...(followedBy.length ? { followedBy } : {}) },
      };
    }

    const created = await this.client.request(create, workItemSchema);
    if (!created.sent) throw new Error('azure-boards: the bug was not sent');
    const id = String(created.data.id);
    try {
      await this.attachEvidence(id, bug.attachments.map(upload));
    } catch (error) {
      // The bug exists; say so, so nobody files it twice.
      throw new Error(`azure-boards: created work item ${id}, but ${(error as Error).message}`, {
        cause: error,
      });
    }
    return { sent: true, status: created.status, data: { key: id, url: this.edit(id) } };
  }

  /** Uploads each file, then attaches them all to the work item in one update. */
  private async attachEvidence(id: string, uploads: IntegrationRequest[]): Promise<void> {
    if (!uploads.length) return;
    const urls: string[] = [];
    for (const upload of uploads) {
      const uploaded = await this.client.request(upload, attachmentSchema);
      if (uploaded.sent) urls.push(uploaded.data.url);
    }
    await this.client.request(this.patch(id, urls.map(attached)), workItemSchema);
  }

  async linkToStory(bugId: string, storyId: string): Promise<Outcome<void>> {
    const outcome = await this.client.request(this.patch(bugId, [this.relation(storyId)]), nothing);
    return outcome.sent ? { ...outcome, data: undefined } : outcome;
  }

  async addComment(id: string, text: string): Promise<Outcome<void>> {
    const outcome = await this.client.request(
      {
        method: 'POST',
        path: `/_apis/wit/workItems/${encodeURIComponent(id)}/comments`,
        query: { 'api-version': COMMENTS_VERSION },
        body: { text: textToHtml(text) },
      },
      nothing,
    );
    return outcome.sent ? { ...outcome, data: undefined } : outcome;
  }

  async issueState(id: string): Promise<IssueState> {
    const item = await this.read(id, [FIELD.state]);
    const status = stringField(item.fields[FIELD.state]) || 'Unknown';
    return {
      key: String(item.id),
      status,
      resolved: (this.options.resolvedStates ?? RESOLVED).includes(status),
    };
  }
}

function attached(url: string): PatchOp {
  return {
    op: 'add',
    path: '/relations/-',
    value: { rel: 'AttachedFile', url, attributes: { comment: 'Evidence from aiqa' } },
  };
}

function stringField(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
