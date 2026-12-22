// aiqa notify: sends a suite's latest run as one message to Slack, Teams and e-mail.
import {
  CHANNELS,
  notify,
  notifyRunSchema,
  type Channel,
  type ChannelResult,
  type NotifyRun,
} from '@aiqa/integrations';
import { outcomesOf, summarize, type StoredRun } from '@aiqa/reporting-engine';
import type { Env } from '@aiqa/shared';
import { ConfigError } from '@aiqa/shared';

/**
 * `aiqa notify`: the latest recorded run of a suite as one message to Slack, Teams and e-mail, with
 * what changed since the run before it. Channels that are not configured are skipped, so the same
 * step runs in a fork with no secrets and sends nothing.
 */
export interface NotifyFlags {
  suite?: string;
  to?: string;
  onlyFailures?: boolean;
  reportUrl?: string;
  /** Only runs that started at or after this (ISO time, or milliseconds): this CI build's runs. */
  since?: string;
  send?: boolean;
}

const ANSI = /\u001b\[[0-9;]*m/g;
/** The first line of an error, colour codes removed and kept short. */
export const firstLine = (message = ''): string => {
  const line =
    message
      .replace(ANSI, '')
      .split('\n')
      .find((l) => l.trim()) ?? '';
  return line.trim().slice(0, 200);
};

/** The CI run's page, so a message links somewhere even without a published report. */
export function ciRunUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID)
    return `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  if (env.BUILD_URL?.startsWith('http')) return env.BUILD_URL;
  if (env.SYSTEM_COLLECTIONURI && env.SYSTEM_TEAMPROJECT && env.BUILD_BUILDID)
    return `${env.SYSTEM_COLLECTIONURI}${encodeURIComponent(env.SYSTEM_TEAMPROJECT)}/_build/results?buildId=${env.BUILD_BUILDID}`;
  return undefined;
}

/** The latest run of the suite (the latest of any suite when none is named), against the one before. */
export function buildNotifyRun(
  runs: readonly StoredRun[],
  options: { suite?: string; reportUrl?: string } = {},
): NotifyRun | undefined {
  const ofSuite = (suite: string) => runs.filter((r) => r.run.suite === suite);
  const latest = options.suite ? ofSuite(options.suite).at(-1) : runs.at(-1);
  if (!latest) return undefined;
  const sameSuite = ofSuite(latest.run.suite);
  // The run just before the latest one of its suite; the first run has none.
  const at = sameSuite.indexOf(latest);
  const before = at >= 1 ? outcomesOf(sameSuite[at - 1]!.results) : undefined;

  const outcomes = outcomesOf(latest.results);
  const failedBefore = new Set(before?.filter((o) => o.outcome === 'failed').map((o) => o.testId));
  const failed = outcomes.filter((o) => o.outcome === 'failed');
  const summary = summarize(latest);

  return notifyRunSchema.parse({
    suite: latest.run.suite,
    pipeline: latest.run.pipeline ?? 'local',
    branch: latest.run.branch,
    sha: latest.run.gitSha,
    reportUrl: options.reportUrl,
    startedAt: latest.run.startedAt,
    durationMs: summary.durationMs,
    total: summary.total,
    passed: summary.passed,
    failed: summary.failed,
    flaky: summary.flaky,
    skipped: summary.skipped,
    failures: failed.map((o) => ({
      title: o.project ? `${o.title} [${o.project}]` : o.title,
      file: o.file,
      error: firstLine(o.errorMessage),
      isNew: before !== undefined && !failedBefore.has(o.testId),
    })),
    changes: before && {
      newlyFailing: failed.filter((o) => !failedBefore.has(o.testId)).map((o) => o.title),
      fixed: before
        .filter((o) => o.outcome === 'failed')
        .filter((o) => outcomes.some((now) => now.testId === o.testId && now.outcome !== 'failed'))
        .map((o) => o.title),
    },
  });
}

/** The channels in --to, checked; every channel when it is not given. */
export function parseChannels(to?: string): Channel[] {
  if (!to) return [...CHANNELS];
  const asked = to
    .split(',')
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  const unknown = asked.filter((c) => !(CHANNELS as readonly string[]).includes(c));
  if (unknown.length)
    throw new ConfigError(`--to: ${unknown.join(', ')} is not one of ${CHANNELS.join(', ')}.`);
  return asked as Channel[];
}

const SETUP: Record<Channel, string> = {
  slack: 'SLACK_WEBHOOK_URL',
  teams: 'TEAMS_WEBHOOK_URL',
  email: 'NOTIFY_EMAIL_TO (and SMTP_URL for a server other than the stack Mailpit)',
};

export function formatResults(results: readonly ChannelResult[]): string {
  return results
    .map((r) => {
      switch (r.status) {
        case 'not-configured':
          return `${r.channel}: not configured, nothing sent (set ${SETUP[r.channel]} to turn it on).`;
        case 'skipped':
          return `${r.channel}: skipped, ${r.reason}.`;
        case 'sent':
          return `${r.channel}: sent, ${r.detail}.`;
        default:
          return r.preview;
      }
    })
    .join('\n\n');
}

/** The variables `aiqa notify` reads; a CI system passes them even when they are not set. */
export const NOTIFY_VARIABLES = [
  'SLACK_WEBHOOK_URL',
  'TEAMS_WEBHOOK_URL',
  'NOTIFY_EMAIL_TO',
  'SMTP_URL',
  'MAIL_FROM',
] as const;

/**
 * The environment with the notifiers' unset secrets taken out: GitHub Actions passes a missing
 * secret as an empty string, and Azure DevOps passes a missing variable as its own name, `$(NAME)`.
 * Either would otherwise be read as a webhook URL that is not valid.
 */
export function notifyEnv(source: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...source };
  for (const name of NOTIFY_VARIABLES) {
    const value = env[name]?.trim();
    if (!value || /^\$\([\w.]+\)$/.test(value)) delete env[name];
  }
  return env;
}

/** --since as a time: an ISO date, or milliseconds since 1970 (Jenkins' build start). */
export function parseSince(since?: string): number | undefined {
  if (!since) return undefined;
  const at = /^\d+$/.test(since) ? Number(since) : Date.parse(since);
  if (Number.isNaN(at))
    throw new ConfigError(`--since: ${since} is not a time (an ISO date or milliseconds).`);
  return at;
}

export async function runNotify(flags: NotifyFlags, runs: readonly StoredRun[], env: Env): Promise<string> {
  const channels = parseChannels(flags.to);
  const since = parseSince(flags.since);
  const recent = since === undefined ? runs : runs.filter((r) => Date.parse(r.run.startedAt) >= since);
  const suites = flags.suite
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean) ?? [undefined];
  const reportUrl = flags.reportUrl ?? ciRunUrl();
  const out: string[] = [];
  for (const suite of suites) {
    const run = buildNotifyRun(runs, { suite, reportUrl });
    const latestIsRecent =
      run && recent.some((r) => r.run.suite === run.suite && r.run.startedAt === run.startedAt);
    if (!run || !latestIsRecent) {
      const when = since === undefined ? '' : ' in this build';
      out.push(
        suite
          ? `${suite}: no recorded run${when}, so nothing to say.`
          : `No runs recorded${when}, so nothing to say. Run "pnpm test:api" or "pnpm test:ui" first.`,
      );
      continue;
    }
    const results = await notify(run, { env, channels, onlyFailures: flags.onlyFailures, send: flags.send });
    out.push(suites.length > 1 ? `${run.suite}:\n${formatResults(results)}` : formatResults(results));
  }
  return out.join('\n\n');
}
