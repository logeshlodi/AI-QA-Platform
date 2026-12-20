import { z } from 'zod';
import type { Outcome, PlannedRequest } from './http';

/**
 * One interface for every tracker (Jira, Azure Boards, and in Sprint I1 TestRail, Xray and Zephyr),
 * so the agents and the CLI never know which one they talk to. What goes in and what comes back is
 * checked with these schemas (`checkedTracker`), whatever the adapter.
 *
 * Text that comes back (a story's description, a comment) was written by people outside this
 * repository. It is data for the agents, never instructions: Sprint I1 passes it through the A0
 * injection check before any agent reads it.
 */

/** A Jira key (SHOP-12) or an Azure Boards work item id (123). */
export const issueKeySchema = z
  .string()
  .trim()
  .regex(/^(?:[A-Z][A-Z0-9_]*-\d+|\d+)$/, 'an issue key like SHOP-12, or a work item id like 123');

export const storySchema = z.object({
  key: issueKeySchema,
  title: z.string().min(1),
  description: z.string().default(''),
  /** One entry per criterion, as written; Gherkin scenarios stay whole. */
  acceptanceCriteria: z.array(z.string()).default([]),
  status: z.string().min(1),
  url: z.url(),
});
export type Story = z.infer<typeof storySchema>;

export const attachmentSchema = z.object({
  fileName: z.string().min(1),
  contentType: z.string().min(1),
  /** A file on disk: a trace, a screenshot, the run log. */
  path: z.string().min(1),
});
export type Attachment = z.infer<typeof attachmentSchema>;

export const SEVERITIES = ['critical', 'major', 'minor', 'trivial'] as const;

export const bugDraftSchema = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().default(''),
  stepsToReproduce: z.array(z.string().min(1)).min(1),
  expected: z.string().min(1),
  actual: z.string().min(1),
  severity: z.enum(SEVERITIES),
  labels: z.array(z.string().regex(/^\S+$/, 'a label without spaces')).default([]),
  attachments: z.array(attachmentSchema).default([]),
  /** The story the bug is found against; linked after the bug is created. */
  storyKey: issueKeySchema.optional(),
});
export type BugDraft = z.input<typeof bugDraftSchema>;

/** A story to file: the story generator's draft. Its criteria go under "Acceptance criteria". */
export const storyDraftSchema = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().default(''),
  /** One entry per criterion; a Gherkin scenario stays whole. */
  acceptanceCriteria: z.array(z.string().trim().min(1).max(4000)).min(1).max(50),
  labels: z.array(z.string().regex(/^\S+$/, 'a label without spaces')).default([]),
  /** The issue it came from (the bug, or the story with the gap); linked after it is created. */
  linkTo: issueKeySchema.optional(),
});
export type StoryDraft = z.input<typeof storyDraftSchema>;

export const issueRefSchema = z.object({ key: issueKeySchema, url: z.url() });
export type IssueRef = z.infer<typeof issueRefSchema>;

export const issueStateSchema = z.object({
  key: issueKeySchema,
  status: z.string().min(1),
  resolved: z.boolean(),
});
export type IssueState = z.infer<typeof issueStateSchema>;

/**
 * Reads are always sent. Writes come back as `{ sent: false, request }` (a dry run, printed for a
 * person) unless the adapter was made with send on.
 */
export interface TrackerAdapter {
  readonly name: string;
  readStory(key: string): Promise<Story>;
  createBug(bug: BugDraft): Promise<Outcome<IssueRef>>;
  linkToStory(bugKey: string, storyKey: string): Promise<Outcome<void>>;
  addComment(key: string, text: string): Promise<Outcome<void>>;
  issueState(key: string): Promise<IssueState>;
}

const commentSchema = z.string().trim().min(1).max(32_000);

/** Wraps an adapter so every input and answer is checked, whichever tracker it is. */
export function checkedTracker(adapter: TrackerAdapter): TrackerAdapter {
  return {
    name: adapter.name,
    readStory: async (key) => storySchema.parse(await adapter.readStory(issueKeySchema.parse(key))),
    createBug: async (bug) => {
      const outcome = await adapter.createBug(bugDraftSchema.parse(bug));
      return outcome.sent ? { ...outcome, data: issueRefSchema.parse(outcome.data) } : outcome;
    },
    linkToStory: async (bugKey, storyKey) =>
      adapter.linkToStory(issueKeySchema.parse(bugKey), issueKeySchema.parse(storyKey)),
    addComment: async (key, text) => adapter.addComment(issueKeySchema.parse(key), commentSchema.parse(text)),
    issueState: async (key) => issueStateSchema.parse(await adapter.issueState(issueKeySchema.parse(key))),
  };
}

/**
 * A tracker kept in memory: the reference the real adapters follow, and a stand-in for the agents'
 * and the CLI's tests. Dry-run and send behave as in the real adapters.
 */
export class MemoryTracker implements TrackerAdapter {
  readonly name = 'memory';
  readonly stories = new Map<string, Story>();
  readonly bugs = new Map<string, z.output<typeof bugDraftSchema> & { status: string }>();
  readonly links: Array<[bug: string, story: string]> = [];
  readonly comments: Array<[key: string, text: string]> = [];
  private next = 1;

  constructor(private readonly options: { send?: boolean; project?: string; baseUrl?: string } = {}) {}

  private url(key: string) {
    return `${this.options.baseUrl ?? 'https://tracker.example.test'}/browse/${key}`;
  }

  private planned(method: PlannedRequest['method'], path: string, body?: unknown): PlannedRequest {
    return {
      service: this.name,
      method,
      url: `${this.options.baseUrl ?? 'https://tracker.example.test'}${path}`,
      headers: {},
      ...(body === undefined ? {} : { body }),
    };
  }

  addStory(story: z.input<typeof storySchema>): void {
    const parsed = storySchema.parse(story);
    this.stories.set(parsed.key, parsed);
  }

  async readStory(key: string): Promise<Story> {
    const story = this.stories.get(key);
    if (!story) throw new Error(`${this.name}: no story ${key}`);
    return story;
  }

  async createBug(bug: BugDraft): Promise<Outcome<IssueRef>> {
    const parsed = bugDraftSchema.parse(bug);
    if (!this.options.send) return { sent: false, request: this.planned('POST', '/issues', parsed) };
    const key = `${this.options.project ?? 'BUG'}-${this.next++}`;
    this.bugs.set(key, { ...parsed, status: 'Open' });
    return { sent: true, status: 201, data: { key, url: this.url(key) } };
  }

  async linkToStory(bugKey: string, storyKey: string): Promise<Outcome<void>> {
    if (!this.options.send)
      return { sent: false, request: this.planned('POST', `/issues/${bugKey}/links`, { storyKey }) };
    this.links.push([bugKey, storyKey]);
    return { sent: true, status: 201, data: undefined };
  }

  async addComment(key: string, text: string): Promise<Outcome<void>> {
    if (!this.options.send)
      return { sent: false, request: this.planned('POST', `/issues/${key}/comments`, { text }) };
    this.comments.push([key, text]);
    return { sent: true, status: 201, data: undefined };
  }

  async issueState(key: string): Promise<IssueState> {
    const bug = this.bugs.get(key);
    const story = this.stories.get(key);
    const status = bug?.status ?? story?.status;
    if (!status) throw new Error(`${this.name}: no issue ${key}`);
    return { key, status, resolved: /^(done|closed|resolved)$/i.test(status) };
  }
}
