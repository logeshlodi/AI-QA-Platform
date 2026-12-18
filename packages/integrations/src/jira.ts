import { ConfigError } from '@aiqa/shared';
import { z } from 'zod';
import { adfToText, textToAdf } from './adf';
import { IntegrationClient, type ClientOptions, type Outcome, type PlannedRequest } from './http';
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
const attachmentsSchema = z.array(z.object({ id: z.string(), filename: z.string() }));
const nothing = z.unknown();

/** The criteria under an "Acceptance criteria" heading (or a line saying it), one entry each. */
export function acceptanceCriteriaFrom(text: string): string[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^\s*(?:#{1,6}\s*)?acceptance criteria\s*:?\s*$/i.test(l));
  if (start < 0) return [];
  const section: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    section.push(line);
  }
  return splitCriteria(section.join('\n'));
}

const LIST_ITEM = /^\s*(?:[-*]|\d+[.)])\s+/;

/**
 * Criteria as written: each list item is one; otherwise each paragraph is one, so a Gherkin scenario
 * (Scenario, Given, When, Then on consecutive lines) stays whole.
 */
export function splitCriteria(text: string): string[] {
  const items: string[] = [];
  for (const paragraph of text.split(/\n\s*\n/)) {
    const lines = paragraph.split('\n').filter((l) => l.trim());
    if (!lines.length) continue;
    if (LIST_ITEM.test(lines[0]!)) {
      for (const line of lines) {
        if (LIST_ITEM.test(line) || !items.length) items.push(line.replace(LIST_ITEM, '').trim());
        else items[items.length - 1] += ` ${line.trim()}`;
      }
    } else items.push(lines.map((l) => l.trim()).join('\n'));
  }
  return items.filter(Boolean);
}

/** The bug's description as plain text: what the Bug agent found, in the order a developer reads it. */
export function bugText(bug: z.output<typeof bugDraftSchema>): string {
  return [
    bug.description.trim(),
    `## Steps to reproduce\n${bug.stepsToReproduce.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
    `## Expected\n${bug.expected}`,
    `## Actual\n${bug.actual}`,
    `Severity: ${bug.severity}`,
    bug.attachments.length ? `Evidence attached: ${bug.attachments.map((a) => a.fileName).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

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
      const then: PlannedRequest[] = [];
      if (bug.attachments.length) then.push(this.client.plan(attach('NEW')));
      if (bug.storyKey) then.push(this.client.plan(this.link('NEW', bug.storyKey)));
      return { sent: false, request: { ...this.client.plan(create), ...(then.length ? { then } : {}) } };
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
}
