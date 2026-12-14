import { z } from 'zod';

/** Mailpit's API (infrastructure/docker/stack.compose.yml), where every mail the stack sends lands. */
export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025';

const address = z.object({ Name: z.string(), Address: z.string() });

const summary = z.object({
  ID: z.string(),
  From: address,
  To: z.array(address),
  Subject: z.string(),
  Created: z.string(),
});

const searchResult = z.object({ messages: z.array(summary) });

const attachment = z.object({
  PartID: z.string(),
  FileName: z.string(),
  ContentType: z.string(),
  Size: z.number(),
});

const message = z.object({
  ID: z.string(),
  From: address,
  To: z.array(address),
  Subject: z.string(),
  Text: z.string(),
  HTML: z.string(),
  Attachments: z.array(attachment).default([]),
});

export type MailSummary = z.infer<typeof summary>;
export type Mail = z.infer<typeof message>;
export type MailAttachment = z.infer<typeof attachment>;

async function fetchOk(path: string): Promise<Response> {
  const response = await fetch(`${MAILPIT_URL}${path}`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Mailpit ${path}: HTTP ${response.status}`);
  return response;
}

const get = async (path: string): Promise<unknown> => (await fetchOk(path)).json();

/** Fails early, with the fix, when Mailpit is not running. */
export async function expectMailpitRunning(): Promise<void> {
  try {
    await get('/api/v1/info');
  } catch (error) {
    throw new Error(
      `Mailpit is not answering at ${MAILPIT_URL} (${(error as Error).message}).\n` +
        'Start it with Keycloak: docker compose -f infrastructure/docker/stack.compose.yml up -d --wait keycloak mailpit',
    );
  }
}

/**
 * The newest message to `to` that arrived at or after `since`, or undefined while there is none.
 * Older mail to the same address (an earlier run against the same Mailpit) is ignored, so the specs
 * never need to empty the mailbox and can run side by side.
 */
export async function newestMailTo(to: string, since: Date): Promise<MailSummary | undefined> {
  const found = searchResult.parse(await get(`/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`));
  return found.messages
    .filter((m) => new Date(m.Created).getTime() >= since.getTime())
    .sort((a, b) => b.Created.localeCompare(a.Created))[0];
}

/** One whole message: headers, text and HTML bodies. */
export async function readMail(id: string): Promise<Mail> {
  return message.parse(await get(`/api/v1/message/${encodeURIComponent(id)}`));
}

/** The bytes of one attachment, exactly as the sender attached them. */
export async function readAttachment(id: string, part: MailAttachment): Promise<Buffer> {
  const response = await fetchOk(
    `/api/v1/message/${encodeURIComponent(id)}/part/${encodeURIComponent(part.PartID)}`,
  );
  return Buffer.from(await response.arrayBuffer());
}

/** Every link in a plain-text body, in order. */
export const linksIn = (text: string): string[] => text.match(/https?:\/\/[^\s"<>]+/g) ?? [];

/** Every link of an HTML body with its text, in order, with &amp; written back as &. */
export const htmlLinks = (html: string): { href: string; text: string }[] =>
  [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: m[1]!.replaceAll('&amp;', '&'),
    text: stripTags(m[2]!).trim(),
  }));

/**
 * Drops tags until none is left. One pass can join the pieces around a removed tag into a new one
 * ("<scr<b>ipt>"), so the pass repeats until the text stops changing, and any < or > left after
 * that are pieces of a broken tag and go too.
 */
function stripTags(html: string): string {
  let text = html;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<[^>]*>/g, '');
  } while (text !== previous);
  return text.replace(/[<>]/g, '');
}
