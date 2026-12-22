// E-mail notifications: the run's message sent over SMTP with nodemailer, on when NOTIFY_EMAIL_TO
// is set.
import { ConfigError, loadEnv, type Env } from '@aiqa/shared';
import nodemailer, { type Transporter } from 'nodemailer';
import { maskText } from '../http';
import { isLocalHost } from '../settings';
import {
  formatNotification,
  headline,
  moreFailures,
  runFailed,
  topFailures,
  type NotifyRun,
} from './message';

/**
 * E-mail: the same message as Slack and Teams, sent over SMTP with nodemailer. It is on when
 * NOTIFY_EMAIL_TO is set; SMTP_URL defaults to the local stack's Mailpit (smtp://localhost:1025),
 * which keeps every message and delivers nothing onward, so the e-mail can be checked against a
 * baseline in CI. Any other server must take TLS: smtps://, or smtp:// with STARTTLS required.
 */
export const LOCAL_SMTP = 'smtp://localhost:1025'; // NOSONAR the local stack's Mailpit, plain SMTP by design
export const DEFAULT_FROM = 'AI-QA Platform <no-reply@aiqa.test>';

export interface EmailSettings {
  smtpUrl: URL;
  from: string;
  to: string[];
  /** Strings never printed: the SMTP password. */
  secrets: string[];
}

export type EmailEnv = Pick<Env, 'SMTP_URL' | 'MAIL_FROM' | 'NOTIFY_EMAIL_TO'>;

/**
 * name@domain.tld, checked without a regular expression: one @, no spaces, angle brackets or commas,
 * and a dot inside the domain. A backtracking pattern here ran slow on long crafted strings (CodeQL).
 */
export function isAddress(address: string): boolean {
  if (/[\s<>,]/.test(address)) return false;
  const at = address.indexOf('@');
  if (at < 1 || at !== address.lastIndexOf('@')) return false;
  const domain = address.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  return dot > 0 && dot < domain.length - 1 && !domain.startsWith('.');
}

/** The e-mail settings, or undefined when NOTIFY_EMAIL_TO is not set. */
export function emailSettings(env: EmailEnv = loadEnv()): EmailSettings | undefined {
  if (!env.NOTIFY_EMAIL_TO) return undefined;
  const smtpUrl = new URL(env.SMTP_URL ?? LOCAL_SMTP);
  if (smtpUrl.protocol !== 'smtp:' && smtpUrl.protocol !== 'smtps:')
    throw new ConfigError('email: SMTP_URL must be an smtp:// or smtps:// URL.');
  const to = env.NOTIFY_EMAIL_TO.split(',')
    .map((a) => a.trim())
    .filter(Boolean);
  const bad = to.filter((a) => !isAddress(a));
  if (bad.length)
    throw new ConfigError(`email: NOTIFY_EMAIL_TO has addresses that are not valid: ${bad.join(', ')}.`);
  return {
    smtpUrl,
    from: env.MAIL_FROM ?? DEFAULT_FROM,
    to,
    secrets: [decodeURIComponent(smtpUrl.password)].filter(Boolean),
  };
}

export interface NotifyEmail {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The e-mail as data, so a test (and the Mailpit baseline) can read it without sending. */
export function notifyEmail(run: NotifyRun, settings: Pick<EmailSettings, 'from' | 'to'>): NotifyEmail {
  const title = headline(run);
  const failures = topFailures(run);
  const more = moreFailures(run);
  const item = (f: (typeof failures)[number]) => {
    const name = run.reportUrl
      ? `<a href="${escapeHtml(run.reportUrl)}">${escapeHtml(f.title)}</a>`
      : escapeHtml(f.title);
    const file = f.file ? ` <small>(${escapeHtml(f.file)})</small>` : '';
    const error = f.error ? `<br><code>${escapeHtml(f.error)}</code>` : '';
    return `<li>${f.isNew ? '<strong>New:</strong> ' : ''}${name}${file}${error}</li>`;
  };
  const text = formatNotification(run);
  const lines = text.split('\n');
  const html = [
    `<h2 style="color:${runFailed(run) ? '#b42318' : '#067647'}">${escapeHtml(title)}</h2>`,
    `<p>${escapeHtml(lines[1] ?? '')}</p>`,
    ...(failures.length
      ? [
          '<h3>Failures</h3>',
          '<ul>',
          ...failures.map(item),
          '</ul>',
          ...(more ? [`<p>${escapeHtml(more)}</p>`] : []),
        ]
      : []),
    ...lines
      .slice(2)
      .filter(
        (l) =>
          l.startsWith('Since') ||
          l.startsWith('No change') ||
          l.startsWith('First') ||
          l.startsWith('Fixed'),
      )
      .map((l) => `<p>${escapeHtml(l)}</p>`),
    ...(run.reportUrl ? [`<p><a href="${escapeHtml(run.reportUrl)}">Open the report</a></p>`] : []),
    '<p>AI-QA Platform</p>',
  ].join('\n');
  return { from: settings.from, to: settings.to, subject: `[aiqa] ${title}`, text, html };
}

export type EmailOutcome =
  { sent: false; email: NotifyEmail; server: string } | { sent: true; messageId: string; server: string };

export interface EmailOptions {
  send?: boolean;
  /** For tests: a nodemailer transport (jsonTransport) in place of SMTP. */
  transport?: Transporter;
}

/** The SMTP server as it is printed: the password masked. */
export const smtpServer = (settings: EmailSettings): string =>
  maskText(settings.smtpUrl.toString(), [...settings.secrets, encodeURIComponent(settings.secrets[0] ?? '')]);

/** Sends the e-mail, or returns it as a dry run unless `send` is set. */
export async function notifyByEmail(
  settings: EmailSettings,
  run: NotifyRun,
  options: EmailOptions = {},
): Promise<EmailOutcome> {
  const email = notifyEmail(run, settings);
  const server = smtpServer(settings);
  if (!options.send) return { sent: false, email, server };
  const local = isLocalHost(settings.smtpUrl.hostname);
  // A server other than the local Mailpit must encrypt: smtps://, or STARTTLS before the password.
  // Sonar reports the call as unencrypted because it can't see that; its NOSONAR sits on that line.
  const smtp = {
    url: settings.smtpUrl.toString(),
    ...(local || settings.smtpUrl.protocol === 'smtps:' ? {} : { requireTLS: true }),
  };
  const transport = options.transport ?? nodemailer.createTransport(smtp); // NOSONAR plain SMTP only for localhost
  try {
    const info = (await transport.sendMail({ ...email, to: email.to.join(', ') })) as { messageId?: string };
    return { sent: true, messageId: info.messageId ?? '', server };
  } finally {
    transport.close();
  }
}

/** What a dry run of the e-mail prints. */
export function formatEmailDryRun(outcome: Extract<EmailOutcome, { sent: false }>): string {
  return [
    `Dry run, nothing sent to email (add --send to send it):`,
    `SMTP ${outcome.server}`,
    `From: ${outcome.email.from}`,
    `To: ${outcome.email.to.join(', ')}`,
    `Subject: ${outcome.email.subject}`,
    '',
    outcome.email.text,
  ].join('\n');
}
