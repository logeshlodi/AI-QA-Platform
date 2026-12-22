// Slack notifications: the run's message posted to an incoming webhook as Block Kit sections.
import { z } from 'zod';
import { IntegrationClient, type ClientOptions, type Outcome } from '../http';
import type { ServiceSettings } from '../settings';
import {
  changesLine,
  countsLine,
  headline,
  moreFailures,
  runFailed,
  topFailures,
  type NotifyRun,
} from './message';

/**
 * Slack: one message to an incoming webhook (https://api.slack.com/messaging/webhooks), as Block Kit
 * sections with a plain `text` for notifications and screen readers. Slack answers 200 with the text
 * "ok"; anything else is an error the client raises with Slack's own reason (invalid_payload,
 * no_service ...).
 */

/** Slack's mrkdwn needs &, < and > escaped; nothing else is special in plain text. */
export const slackEscape = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const link = (url: string, label: string) => `<${url}|${slackEscape(label)}>`;
const MAX_SECTION = 2900; // Slack refuses a section's text over 3000 characters.
const clip = (text: string) => (text.length > MAX_SECTION ? `${text.slice(0, MAX_SECTION - 1)}…` : text);

export function slackMessage(run: NotifyRun): { text: string; blocks: unknown[] } {
  const icon = runFailed(run) ? ':red_circle:' : ':large_green_circle:';
  const title = headline(run);
  const blocks: unknown[] = [
    { type: 'section', text: { type: 'mrkdwn', text: `${icon} *${slackEscape(title)}*` } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: slackEscape(countsLine(run)) }] },
  ];

  const failures = topFailures(run);
  if (failures.length) {
    const lines = failures.map((f) => {
      const name = run.reportUrl ? link(run.reportUrl, f.title) : slackEscape(f.title);
      const where = f.file ? ` _${slackEscape(f.file)}_` : '';
      const error = f.error ? `\n> ${slackEscape(f.error)}` : '';
      return `• ${f.isNew ? '*new* ' : ''}${name}${where}${error}`;
    });
    const more = moreFailures(run);
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: clip([...lines, ...(more ? [more] : [])].join('\n')) },
    });
  }

  const changes = [slackEscape(changesLine(run))];
  if (run.changes?.fixed.length)
    changes.push(`Fixed: ${slackEscape(run.changes.fixed.slice(0, 5).join('; '))}`);
  blocks.push({ type: 'section', text: { type: 'mrkdwn', text: clip(changes.join('\n')) } });

  if (run.reportUrl)
    blocks.push({
      type: 'actions',
      elements: [
        { type: 'button', text: { type: 'plain_text', text: 'Open the report' }, url: run.reportUrl },
      ],
    });

  return { text: title, blocks };
}

/** Posts the message, or returns it as a dry run unless `send` is set. */
export function notifySlack(
  settings: ServiceSettings,
  run: NotifyRun,
  options: ClientOptions,
): Promise<Outcome<unknown>> {
  const client = new IntegrationClient(settings, options);
  return client.request(
    { method: 'POST', path: settings.baseUrl.toString(), body: slackMessage(run) },
    z.unknown(),
  );
}
