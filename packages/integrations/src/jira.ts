// The Jira tracker: reads stories and their acceptance criteria and files bugs through the Jira
// Cloud REST API.
import { ConfigError } from '@aiqa/shared';
import { z } from 'zod';
import { adfToText, textToAdf } from './adf';
import { acceptanceCriteriaFrom, bugText, splitCriteria } from './criteria';
import { IntegrationClient, type ClientOptions, type Outcome, type PlannedRequest } from './http';
import type { ServiceSettings } from './settings';
import {
  bugDraftSchema,
  issueRefSchema,
  storyDraftSchema,
  type BugDraft,
  type IssueRef,
  type IssueState,
  type Story,
  type StoryDraft,
  type TrackerAdapter,
} from './tracker';

/**
 * Jira Cloud through REST API v3: read a story, file a bug with its evidence attached, link it to the
 * story, comment, and read an issue's state. Rich text goes through Atlassian Document Format
 * (`adf.ts`). Like every adapter, writes are dry runs unless the client was made with send on.
 */
export interface JiraOptions extends Omit<ClientOptions, 'send'> {
  /** The project bugs are filed in (SHOP). Needed only to create a bug. */
  project?: string;
  /** true sends writes; false (the default) returns them as dry runs. */
  send?: boolean;
  /** The issue type a bug is filed as. */
  bugType?: string;
  /** The issue type a generated story is filed as. */
  storyType?: string;
  /** The link type between a bug and its story; Jira's default "Relates" exists on every site. */
  linkType?: string;
  /**
   * Set the bug's priority from its severity. Team-managed projects can leave priority off the
   * create screen, and Jira then refuses the field: turn this off for them.
   */
  priority?: boolean;
  /** A custom field that holds acceptance criteria (customfield_10035), when a site has one. */
  acceptanceCriteriaField?: string;
}

const PRIORITY: Record<z.output<typeof bugDraftSchema>['severity'], string> = {
  critical: 'Highest',
  major: 'High',
  minor: 'Low',
  trivial: 'Lowest',
};

const API = '/rest/api/3';

const issueSchema = z.object({
  key: z.string(),
  fields: z
    .object({
      summary: z.string().optional(),
      description: z.unknown().optional(),
      status: z.object({
        name: z.string(),
        statusCategory: z.object({ key: z.string() }).optional(),
      }),
      resolution: z.object({ name: z.string() }).nullish(),
    })
    .loose(),
});

const createdSchema = z.object({ id: z.string(), key: z.string() });
const myselfSchema = z.object({ accountId: z.string(), displayName: z.string() });
const keysSchema = z.object({
  issues: z.array(z.object({ key: z.string() })),
  nextPageToken: z.string().nullish(),
  isLast: z.boolean().optional(),
});

/** The most issues one search returns, so a query that matches a whole site stops in time. */
export const MAX_SEARCH_ISSUES = 200;
const attachmentsSchema = z.array(z.object({ id: z.string(), filename: z.string() }));
const nothing = z.unknown();

export class JiraTracker implements TrackerAdapter {
  readonly name = 'jira';
  private readonly client: IntegrationClient;

  constructor(
    private readonly settings: ServiceSettings,
    private readonly options: JiraOptions,
  ) {
    if (settings.name !== 'jira')
      throw new ConfigError(`JiraTracker needs the jira settings, not ${settings.name}.`);
    this.client = new IntegrationClient(settings, options);
  }

  private browse(key: string): string {
    return new URL(
      `${this.settings.baseUrl.pathname.replace(/\/$/, '')}/browse/${key}`,
      this.settings.baseUrl,
    ).toString();
  }

  private async get(key: string, fields: string[]) {
    const outcome = await this.client.request(
      { method: 'GET', path: `${API}/issue/${encodeURIComponent(key)}`, query: { fields: fields.join(',') } },
      issueSchema,
    );
    if (!outcome.sent) throw new Error('jira: a read is always sent');
    return outcome.data;
  }

  async readStory(key: string): Promise<Story> {
    const field = this.options.acceptanceCriteriaField;
    const issue = await this.get(key, ['summary', 'description', 'status', ...(field ? [field] : [])]);
    const description = adfToText(issue.fields.description);
    const fromField = field ? splitCriteria(adfToText(issue.fields[field])) : [];
    return {
      key: issue.key,
      title: issue.fields.summary ?? issue.key,
      description,
      acceptanceCriteria: fromField.length ? fromField : acceptanceCriteriaFrom(description),
      status: issue.fields.status.name,
      url: this.browse(issue.key),
    };
  }

  async createBug(draft: BugDraft): Promise<Outcome<IssueRef>> {
    const bug = bugDraftSchema.parse(draft);
    const project = this.options.project;
    if (!project) throw new ConfigError('jira: name the project to file bugs in (its key, like SHOP).');
    const create = {
      method: 'POST' as const,
      path: `${API}/issue`,
      body: {
        fields: {
          project: { key: project },
          issuetype: { name: this.options.bugType ?? 'Bug' },
          summary: bug.title,
          description: textToAdf(bugText(bug)),
          labels: bug.labels,
          ...(this.options.priority === false ? {} : { priority: { name: PRIORITY[bug.severity] } }),
        },
      },
    };
    const attach = (key: string) => ({
      method: 'POST' as const,
      path: `${API}/issue/${encodeURIComponent(key)}/attachments`,
      // Jira refuses an attachment upload without this header (its XSRF check).
      headers: { 'x-atlassian-token': 'no-check' },
      files: bug.attachments.map((a) => ({ field: 'file', ...a })),
    });

    if (!this.options.send) {
      const followedBy: PlannedRequest[] = [];
      if (bug.attachments.length) followedBy.push(this.client.plan(attach('NEW')));
      if (bug.storyKey) followedBy.push(this.client.plan(this.link('NEW', bug.storyKey)));
      return {
        sent: false,
        request: { ...this.client.plan(create), ...(followedBy.length ? { followedBy } : {}) },
      };
    }

    const created = await this.client.request(create, createdSchema);
    if (!created.sent) throw new Error('jira: the bug was not sent');
    const key = created.data.key;
    try {
      if (bug.attachments.length) await this.client.request(attach(key), attachmentsSchema);
      if (bug.storyKey) await this.client.request(this.link(key, bug.storyKey), nothing);
    } catch (error) {
      // The bug exists; say so, so nobody files it twice.
      throw new Error(`jira: created ${key}, but ${(error as Error).message}`, { cause: error });
    }
    return { sent: true, status: created.status, data: { key, url: this.browse(key) } };
  }

  /**
   * Files a story from the story generator: its criteria in the acceptance-criteria field when the
   * site has one, under an "Acceptance criteria" heading in the description otherwise, so readStory
   * reads the same criteria back. Linked to the issue it came from. A dry run unless send is on.
   */
  async createStory(draft: StoryDraft): Promise<Outcome<IssueRef>> {
    const story = storyDraftSchema.parse(draft);
    const project = this.options.project;
    if (!project) throw new ConfigError('jira: name the project to file the story in (its key, like SHOP).');
    const field = this.options.acceptanceCriteriaField;
    const criteria = story.acceptanceCriteria.join('\n\n');
    const description = field
      ? story.description
      : [story.description.trim(), `## Acceptance criteria\n\n${criteria}`].filter(Boolean).join('\n\n');
    const create = {
      method: 'POST' as const,
      path: `${API}/issue`,
      body: {
        fields: {
          project: { key: project },
          issuetype: { name: this.options.storyType ?? 'Story' },
          summary: story.title,
          description: textToAdf(description),
          labels: story.labels,
          ...(field ? { [field]: textToAdf(criteria) } : {}),
        },
      },
    };
    if (!this.options.send) {
      const plan = this.client.plan(create);
      return {
        sent: false,
        request: story.linkTo
          ? { ...plan, followedBy: [this.client.plan(this.link('NEW', story.linkTo))] }
          : plan,
      };
    }
    const created = await this.client.request(create, createdSchema);
    if (!created.sent) throw new Error('jira: the story was not sent');
    const key = created.data.key;
    try {
      if (story.linkTo) await this.client.request(this.link(key, story.linkTo), nothing);
    } catch (error) {
      throw new Error(`jira: created ${key}, but ${(error as Error).message}`, { cause: error });
    }
    return {
      sent: true,
      status: created.status,
      data: issueRefSchema.parse({ key, url: this.browse(key) }),
    };
  }

  private link(bugKey: string, storyKey: string) {
    return {
      method: 'POST' as const,
      path: `${API}/issueLink`,
      body: {
        type: { name: this.options.linkType ?? 'Relates' },
        inwardIssue: { key: bugKey },
        outwardIssue: { key: storyKey },
      },
    };
  }

  async linkToStory(bugKey: string, storyKey: string): Promise<Outcome<void>> {
    const outcome = await this.client.request(this.link(bugKey, storyKey), nothing);
    return outcome.sent ? { ...outcome, data: undefined } : outcome;
  }

  async addComment(key: string, text: string): Promise<Outcome<void>> {
    const outcome = await this.client.request(
      {
        method: 'POST',
        path: `${API}/issue/${encodeURIComponent(key)}/comment`,
        body: { body: textToAdf(text) },
      },
      nothing,
    );
    return outcome.sent ? { ...outcome, data: undefined } : outcome;
  }

  async issueState(key: string): Promise<IssueState> {
    const issue = await this.get(key, ['status', 'resolution']);
    const status = issue.fields.status;
    return {
      key: issue.key,
      status: status.name,
      resolved: status.statusCategory?.key === 'done' || Boolean(issue.fields.resolution),
    };
  }

  /**
   * The keys of the issues a JQL query matches, in the query's order, at most `limit`. Reads only.
   * Callers build the query from checked values (a sprint number, an issue key), never raw text.
   */
  /** Who the token signs in as (`GET /myself`): how `aiqa jira login` checks a token before keeping it. */
  async whoAmI(): Promise<{ accountId: string; displayName: string }> {
    const outcome = await this.client.request({ method: 'GET', path: `${API}/myself` }, myselfSchema);
    if (!outcome.sent) throw new Error('jira: a read is always sent');
    return outcome.data;
  }

  async searchKeys(jql: string, limit = MAX_SEARCH_ISSUES): Promise<string[]> {
    const keys: string[] = [];
    let token: string | undefined;
    while (keys.length < limit) {
      const outcome = await this.client.request(
        {
          method: 'GET',
          path: `${API}/search/jql`,
          query: { jql, fields: 'summary', maxResults: '50', ...(token ? { nextPageToken: token } : {}) },
        },
        keysSchema,
      );
      if (!outcome.sent) throw new Error('jira: a read is always sent');
      keys.push(...outcome.data.issues.map((i) => i.key));
      token = outcome.data.nextPageToken ?? undefined;
      if (!token || outcome.data.isLast) break;
    }
    return keys.slice(0, limit);
  }
}
