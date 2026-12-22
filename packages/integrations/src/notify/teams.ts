// Microsoft Teams notifications: the run's message posted to an incoming webhook as an Adaptive
// Card.
import { z } from 'zod';
import { IntegrationClient, type ClientOptions, type Outcome } from '../http';
import type { ServiceSettings } from '../settings';
import {
  changesLine,
  countsLine,
  headline,
  moreFailures,
  runFailed,
  titleWithFile,
  topFailures,
  type NotifyFailure,
  type NotifyRun,
} from './message';

/**
 * Microsoft Teams: one Adaptive Card posted to an incoming webhook, either a Workflows webhook (the
 * "Post to a channel when a webhook request is received" template) or a classic Office 365
 * connector. Both take the card wrapped in a message with one attachment
 * (https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/connectors-using);
 * Workflows answers 202 with no body, a connector 200 with "1".
 */
export const ADAPTIVE_CARD = 'application/vnd.microsoft.card.adaptive';

const text = (value: string, extra: Record<string, unknown> = {}) => ({
  type: 'TextBlock',
  text: value,
  wrap: true,
  ...extra,
});

/** A failure's title, and its error under it when there is one. */
function failureBlocks(f: NotifyFailure): unknown[] {
  const title = text(`${f.isNew ? '**New:** ' : ''}${titleWithFile(f)}`, { spacing: 'Small' });
  if (!f.error) return [title];
  return [title, text(f.error, { isSubtle: true, spacing: 'None', fontType: 'Monospace' })];
}

export function teamsCard(run: NotifyRun): Record<string, unknown> {
  const failures = topFailures(run);
  const more = moreFailures(run);
  const body: unknown[] = [
    text(headline(run), { size: 'Medium', weight: 'Bolder', color: runFailed(run) ? 'Attention' : 'Good' }),
    text(countsLine(run), { isSubtle: true, spacing: 'None' }),
  ];
  if (failures.length) {
    body.push(text('Failures', { weight: 'Bolder', spacing: 'Medium' }));
    body.push(...failures.flatMap(failureBlocks));
    if (more) body.push(text(more, { isSubtle: true }));
  }
  body.push(text(changesLine(run), { spacing: 'Medium' }));
  if (run.changes?.fixed.length)
    body.push(text(`Fixed: ${run.changes.fixed.slice(0, 5).join('; ')}`, { spacing: 'None' }));

  return {
    $schema: 'https://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    msteams: { width: 'Full' },
    body,
    ...(run.reportUrl
      ? { actions: [{ type: 'Action.OpenUrl', title: 'Open the report', url: run.reportUrl }] }
      : {}),
  };
}

export function teamsMessage(run: NotifyRun): Record<string, unknown> {
  return {
    type: 'message',
    attachments: [{ contentType: ADAPTIVE_CARD, contentUrl: null, content: teamsCard(run) }],
  };
}

/** Posts the card, or returns it as a dry run unless `send` is set. */
export function notifyTeams(
  settings: ServiceSettings,
  run: NotifyRun,
  options: ClientOptions,
): Promise<Outcome<unknown>> {
  const client = new IntegrationClient(settings, options);
  return client.request(
    { method: 'POST', path: settings.baseUrl.toString(), body: teamsMessage(run) },
    z.unknown(),
  );
}
