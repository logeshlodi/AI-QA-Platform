// aiqa agents file-bug: files the bug agent's report as an issue in a tracker and records the issue
// beside the report.
import { BUG_SEVERITIES, maskPii, type BugReport, type BugSeverity } from '@aiqa/ai-agents';
import {
  AzureBoardsTracker,
  JiraTracker,
  allowedHosts,
  checkedTracker,
  formatDryRun,
  integrationSettings,
  type Attachment,
  type BugDraft,
  type TrackerAdapter,
} from '@aiqa/integrations';
import { ConfigError, type Env } from '@aiqa/shared';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

// Filing the Bug agent's reports in a tracker (Phase 12, Sprint I1). The report on disk stays the
// record; the issue it became is written beside it (`<report>.issue.json`), so a report is never
// filed twice. What leaves the machine is the report with personal data masked, and its evidence.

export const BUG_TRACKERS = ['jira', 'azure'] as const;
export type BugTracker = (typeof BUG_TRACKERS)[number];

export interface FileBugOptions {
  tracker: string;
  /** Jira: the project bugs go to (SHOP); taken from --story when that names one. */
  project?: string;
  /** The story the bug is found against: SHOP-12, or a work item id. */
  story?: string;
  send?: boolean;
}

const SETUP: Record<BugTracker, string> = {
  jira: 'JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN',
  azure: 'AZURE_BOARDS_URL and AZURE_BOARDS_TOKEN',
};

const SEVERITY: Record<BugSeverity, BugDraft['severity']> = {
  blocker: 'critical',
  major: 'major',
  minor: 'minor',
};

const CONTENT_TYPES: Record<string, string> = {
  '.zip': 'application/zip',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webm': 'video/webm',
  '.json': 'application/json',
};

export const filedIssueSchema = z.object({
  tracker: z.enum(BUG_TRACKERS),
  key: z.string().min(1),
  url: z.url(),
  filedAt: z.string(),
});
export type FiledIssue = z.infer<typeof filedIssueSchema>;

function trackerName(value: string): BugTracker {
  const name = value.toLowerCase();
  if (!(BUG_TRACKERS as readonly string[]).includes(name))
    throw new ConfigError(`--file takes ${BUG_TRACKERS.join(' or ')}, not ${value}.`);
  return name as BugTracker;
}

/** The tracker --file names, from the .env settings; a dry run unless --send. */
export function bugTracker(options: FileBugOptions, env: Env, fetchImpl?: typeof fetch): TrackerAdapter {
  const name = trackerName(options.tracker);
  const settings = integrationSettings(env);
  const service = settings[name === 'azure' ? 'azure-boards' : 'jira'];
  if (!service) throw new ConfigError(`${name} is not set up: set ${SETUP[name]} in .env.`);
  const common = {
    allowedHosts: allowedHosts(settings),
    send: options.send,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  };
  if (name === 'azure') return checkedTracker(new AzureBoardsTracker(service, common));
  const project = options.project ?? /^([A-Z][A-Z0-9_]*)-\d+$/.exec(options.story ?? '')?.[1];
  if (!project)
    throw new ConfigError(
      'jira: name the project bugs go to (--project SHOP), or the story (--story SHOP-12).',
    );
  return checkedTracker(new JiraTracker(service, { ...common, project }));
}

const masked = (text: string) => maskPii(text).text;

/**
 * The evidence files that exist, as attachments. The Markdown report is not one: its words go in the
 * bug itself, with personal data masked.
 */
export function evidenceOf(report: BugReport, root: string): Attachment[] {
  const files = [report.evidence.trace, report.evidence.screenshot, report.evidence.log];
  const seen = new Set<string>();
  const out: Attachment[] = [];
  for (const file of files) {
    if (!file) continue;
    const full = path.resolve(root, file);
    if (seen.has(full) || !fs.existsSync(full)) continue;
    seen.add(full);
    const contentType = CONTENT_TYPES[path.extname(full).toLowerCase()] ?? 'text/plain';
    out.push({ fileName: path.basename(full), contentType, path: full });
  }
  return out;
}

/** The report as a tracker's bug: its own words, the run's facts, personal data masked. */
export function bugDraftOf(report: BugReport, attachments: Attachment[], story?: string): BugDraft {
  const where = `${report.test.file} › ${report.test.title}${report.test.project ? ` (${report.test.project})` : ''}`;
  const description = [
    report.summary,
    '',
    `Test: ${where}`,
    `Run: ${report.runId}`,
    '',
    'Error:',
    report.error,
    '',
    `Why this is a product bug: ${report.triage.reason}`,
    ...report.triage.evidence.map((e) => `- ${e}`),
    '',
    `Filed by the AI-QA-Platform bug agent (${report.source}).`,
  ].join('\n');
  return {
    title: masked(report.title),
    description: masked(description),
    stepsToReproduce: report.steps.map(masked),
    expected: masked(report.expected),
    actual: masked(report.actual),
    severity: SEVERITY[report.severity],
    labels: ['aiqa', 'bug-agent'],
    attachments,
    ...(story ? { storyKey: story } : {}),
  };
}

export const issueFileOf = (reportFile: string) => `${reportFile.replace(/\.md$/, '')}.issue.json`;

/** The issue a report was filed as, when it has been. */
export function filedIssue(reportFile: string): FiledIssue | undefined {
  const file = issueFileOf(reportFile);
  if (!fs.existsSync(file)) return undefined;
  return filedIssueSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
}

/**
 * Files one report: a dry run prints the requests; with send the issue is created, its evidence
 * attached, linked to the story, and recorded beside the report. A report already filed is left.
 */
export async function fileBugReport(
  tracker: TrackerAdapter,
  report: BugReport,
  reportFile: string,
  options: { root: string; tracker: string; story?: string; now?: Date },
): Promise<string> {
  const before = filedIssue(reportFile);
  if (before) return `already filed as ${before.key}: ${before.url}`;
  const draft = bugDraftOf(report, evidenceOf(report, options.root), options.story);
  const outcome = await tracker.createBug(draft);
  if (!outcome.sent) return formatDryRun(outcome.request);
  const issue: FiledIssue = {
    tracker: trackerName(options.tracker),
    key: outcome.data.key,
    url: outcome.data.url,
    filedAt: (options.now ?? new Date()).toISOString(),
  };
  fs.writeFileSync(issueFileOf(reportFile), `${JSON.stringify(issue, null, 2)}\n`, { flag: 'wx' });
  return `filed as ${issue.key}: ${issue.url}`;
}

// The report's data, kept beside the Markdown so a report written earlier can be filed later.
const savedReportSchema = z
  .object({
    title: z.string().min(1),
    severity: z.enum(BUG_SEVERITIES),
    summary: z.string(),
    steps: z.array(z.string()).min(1),
    expected: z.string().min(1),
    actual: z.string().min(1),
    test: z.object({ file: z.string(), title: z.string(), project: z.string().optional() }).loose(),
    runId: z.string(),
    error: z.string(),
    evidence: z
      .object({ trace: z.string().optional(), screenshot: z.string().optional(), log: z.string().optional() })
      .default({}),
    triage: z.object({ reason: z.string(), evidence: z.array(z.string()).default([]) }),
    source: z.enum(['rules', 'model']),
  })
  .loose();

export const reportDataFileOf = (reportFile: string) => `${reportFile.replace(/\.md$/, '')}.json`;

/** Writes the report's data beside its Markdown, for filing it later. */
export function saveReportData(reportFile: string, report: BugReport): string {
  const file = reportDataFileOf(reportFile);
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  return file;
}

/** The data of a report written by `aiqa agents bug`, from its Markdown file's path. */
export function readReportData(reportFile: string): BugReport {
  const file = reportDataFileOf(reportFile);
  if (!fs.existsSync(file))
    throw new ConfigError(
      `${reportFile} has no ${path.basename(file)} beside it: only reports written by aiqa agents bug can be filed.`,
    );
  return savedReportSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))) as BugReport;
}

/**
 * The orchestrated run's bug filer: saves each report's data beside its Markdown in the run's
 * folder, then files it. Returns the issue once filed. A dry run returns nothing and keeps the plan
 * in `planned`, so the CLI can print what would have been sent.
 */
export function runBugFiler(
  tracker: TrackerAdapter,
  o: { folder: string; root: string; tracker: string; story?: string; planned?: string[]; now?: () => Date },
): (report: BugReport, artifact?: string) => Promise<{ key: string; url: string } | undefined> {
  return async (report, artifact) => {
    if (!artifact) throw new Error('the report was not written, so there is nothing to file');
    const file = path.join(o.folder, artifact);
    saveReportData(file, report);
    const said = await fileBugReport(tracker, report, file, {
      root: o.root,
      tracker: o.tracker,
      ...(o.story ? { story: o.story } : {}),
      ...(o.now ? { now: o.now() } : {}),
    });
    const issue = filedIssue(file);
    if (!issue) o.planned?.push(`${artifact}:\n${said}`);
    return issue ? { key: issue.key, url: issue.url } : undefined;
  };
}
