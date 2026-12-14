/**
 * The export e-mail: what it says and what it carries, built here as data so a unit test can read it
 * without a mail server, and sent by sendMail over SMTP (the stack's Mailpit by default).
 */
import nodemailer from 'nodemailer';
import { config } from './config';

export interface Attachment {
  filename: string;
  contentType: string;
  content: Buffer | string;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments: Attachment[];
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The message that carries a runs export: one link back to the list, and the files attached. */
export function exportMail(input: {
  to: string;
  name: string;
  suite?: string;
  runs: number;
  attachments: Attachment[];
}): Mail {
  const what = input.suite ? `the ${input.suite} suite` : 'all suites';
  const link = `${config.appUrl}/runs${input.suite ? `?suite=${encodeURIComponent(input.suite)}` : ''}`;
  const files = input.attachments.map((a) => a.filename).join(' and ');
  return {
    to: input.to,
    subject: `Your runs export: ${what}, ${input.runs} run${input.runs === 1 ? '' : 's'}`,
    text: [
      `Hello ${input.name},`,
      '',
      `Attached are the runs of ${what} as ${files}.`,
      `See them in the dashboard: ${link}`,
      '',
      'AI-QA Platform',
    ].join('\n'),
    html: [
      `<p>Hello ${escapeHtml(input.name)},</p>`,
      `<p>Attached are the runs of ${escapeHtml(what)} as ${escapeHtml(files)}.</p>`,
      `<p><a href="${escapeHtml(link)}">See them in the dashboard</a></p>`,
      '<p>AI-QA Platform</p>',
    ].join('\n'),
    attachments: input.attachments,
  };
}

/** Sends one message through the configured SMTP server. */
export async function sendMail(mail: Mail): Promise<void> {
  // TLS follows the URL: smtps:// (or a server that offers STARTTLS) encrypts; the stack's Mailpit
  // default is plain SMTP on localhost and never sends mail onward.
  const transport = nodemailer.createTransport(config.mail.smtpUrl); // NOSONAR set by SMTP_URL, see above
  try {
    await transport.sendMail({ from: config.mail.from, ...mail });
  } finally {
    transport.close();
  }
}
