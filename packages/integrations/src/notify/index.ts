import { formatDryRun, type ClientOptions } from '../http';
import { allowedHosts, integrationSettings, type IntegrationEnv } from '../settings';
import { emailSettings, formatEmailDryRun, notifyByEmail, type EmailEnv, type EmailOptions } from './email';
import { runFailed, type NotifyRun } from './message';
import { notifySlack } from './slack';
import { notifyTeams } from './teams';

export * from './message';
export * from './slack';
export * from './teams';
export * from './email';

/**
 * Sends one run's message to every configured channel. A channel with no webhook or address is
 * skipped quietly, so a fork or a pull request without the secrets sends nothing and still passes.
 */
export const CHANNELS = ['slack', 'teams', 'email'] as const;
export type Channel = (typeof CHANNELS)[number];

export interface NotifyOptions extends Pick<ClientOptions, 'timeoutMs' | 'fetch'> {
  /** Which channels to try; every configured one by default. */
  channels?: readonly Channel[];
  /** Send only when the run failed (CI on failure); a green run is then skipped with a reason. */
  onlyFailures?: boolean;
  /** true sends; false (the default) prints each message as a dry run. */
  send?: boolean;
  env?: IntegrationEnv & EmailEnv;
  /** For tests: the e-mail transport. */
  emailTransport?: EmailOptions['transport'];
}

export type ChannelResult =
  | { channel: Channel; status: 'not-configured' }
  | { channel: Channel; status: 'skipped'; reason: string }
  | { channel: Channel; status: 'dry-run'; preview: string }
  | { channel: Channel; status: 'sent'; detail: string };

export async function notify(run: NotifyRun, options: NotifyOptions = {}): Promise<ChannelResult[]> {
  const channels = options.channels ?? CHANNELS;
  const settings = integrationSettings(options.env);
  const email = emailSettings(options.env);
  const client: ClientOptions = {
    allowedHosts: allowedHosts(settings),
    send: options.send,
    timeoutMs: options.timeoutMs,
    fetch: options.fetch,
  };
  const results: ChannelResult[] = [];

  for (const channel of channels) {
    const configured = channel === 'email' ? email : settings[channel];
    if (!configured) {
      results.push({ channel, status: 'not-configured' });
      continue;
    }
    if (options.onlyFailures && !runFailed(run)) {
      results.push({ channel, status: 'skipped', reason: 'the run passed and --only-failures is set' });
      continue;
    }
    if (channel === 'email') {
      const outcome = await notifyByEmail(email!, run, {
        send: options.send,
        transport: options.emailTransport,
      });
      results.push(
        outcome.sent
          ? { channel, status: 'sent', detail: `to ${email!.to.join(', ')} via ${outcome.server}` }
          : { channel, status: 'dry-run', preview: formatEmailDryRun(outcome) },
      );
      continue;
    }
    const post = channel === 'slack' ? notifySlack : notifyTeams;
    const outcome = await post(settings[channel]!, run, client);
    results.push(
      outcome.sent
        ? { channel, status: 'sent', detail: `${channel} answered ${outcome.status}` }
        : { channel, status: 'dry-run', preview: formatDryRun(outcome.request) },
    );
  }
  return results;
}
