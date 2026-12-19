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

export async function runNotify(flags: NotifyFlags, runs: readonly StoredRun[], env: Env): Promise<string> {
  const channels = parseChannels(flags.to);
  const run = buildNotifyRun(runs, { suite: flags.suite, reportUrl: flags.reportUrl ?? ciRunUrl() });
  if (!run)
    return flags.suite
      ? `No recorded run of the ${flags.suite} suite, so nothing to say. Run it with AIQA_HISTORY=${flags.suite} first.`
      : 'No runs recorded, so nothing to say. Run "pnpm test:api" or "pnpm test:ui" first.';
  const results = await notify(run, { env, channels, onlyFailures: flags.onlyFailures, send: flags.send });
  return formatResults(results);
}
