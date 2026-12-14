import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';

/**
 * Outgoing webhooks, signed the Standard Webhooks way (standardwebhooks.com): a caller registers a
 * URL, the service gives it a secret once, and every order decision is POSTed there with
 * `webhook-id`, `webhook-timestamp` and `webhook-signature: v1,<HMAC-SHA256>` headers. The receiver
 * checks the signature and the timestamp, and uses the id to ignore a delivery it already has: a
 * failed delivery is retried with the same id.
 *
 * Subscriptions live in memory. The demo service runs as one process; a real one would keep them in
 * Postgres and deliver from an outbox, so a restart loses nothing.
 */

export const WEBHOOK_EVENTS = ['order.confirmed', 'order.rejected'] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const webhookRegistration = z.object({
  url: z.url({ protocol: /^https?$/ }),
  events: z
    .array(z.enum(WEBHOOK_EVENTS))
    .min(1)
    .default([...WEBHOOK_EVENTS]),
});

export interface Subscription {
  id: string;
  url: string;
  events: WebhookEvent[];
  /** `whsec_` and the base64 key, as Standard Webhooks writes it. Shown to the caller once. */
  secret: string;
}

/** Who registered each webhook: the token's subject (sub), when the service checks tokens. */
type Owned = Subscription & { owner?: string };

/** The signature header value for one delivery: `v1,` and base64 HMAC-SHA256 of id.timestamp.body. */
export function sign(secret: string, id: string, timestamp: number, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
}

/** Sends one POST and answers its status; throws on a network error. Swapped out in the unit tests. */
export type Post = (url: string, headers: Record<string, string>, body: string) => Promise<number>;

const fetchPost: Post = async (url, headers, body) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
    // A redirect could lead off the allowed hosts, so it counts as a failed delivery.
    redirect: 'manual',
    signal: AbortSignal.timeout(5_000),
  });
  await response.body?.cancel();
  return response.status;
};

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The most subscriptions kept, so a caller in a loop cannot grow the process without end. */
const MAX_SUBSCRIPTIONS = 100;

export type Registered =
  { ok: true; subscription: Subscription } | { ok: false; status: number; error: string };

export class Webhooks {
  private readonly subscriptions = new Map<string, Owned>();

  constructor(
    private readonly allowedHosts: readonly string[],
    private readonly log: (message: string, extra?: Record<string, unknown>) => void,
    private readonly post: Post = fetchPost,
    /** Pauses before the second and third tries. */
    private readonly retryDelaysMs: readonly number[] = [1_000, 5_000],
    private readonly wait: (ms: number) => Promise<void> = pause,
  ) {}

  get enabled(): boolean {
    return this.allowedHosts.length > 0;
  }

  /**
   * `owner` is the caller's token subject: only that caller can remove the webhook later (object-level
   * authorisation). Without auth on the service there is no owner, and any caller can.
   */
  register(input: unknown, owner?: string): Registered {
    if (!this.enabled) return { ok: false, status: 404, error: 'webhooks are turned off on this service' };
    const parsed = webhookRegistration.safeParse(input);
    if (!parsed.success)
      return { ok: false, status: 400, error: parsed.error.issues.map((i) => i.message).join('; ') };
    const host = new URL(parsed.data.url).hostname.toLowerCase();
    if (!this.allowedHosts.includes(host))
      return { ok: false, status: 400, error: `webhooks may only go to ${this.allowedHosts.join(', ')}` };
    if (this.subscriptions.size >= MAX_SUBSCRIPTIONS)
      return { ok: false, status: 409, error: `at most ${MAX_SUBSCRIPTIONS} webhooks; delete one first` };
    const subscription: Subscription = {
      id: randomUUID(),
      url: parsed.data.url,
      events: parsed.data.events,
      secret: `whsec_${randomBytes(24).toString('base64')}`,
    };
    this.subscriptions.set(subscription.id, { ...subscription, ...(owner ? { owner } : {}) });
    return { ok: true, subscription };
  }

  /**
   * Removes a webhook its owner registered. Someone else's is "not found", the same answer as one
   * that does not exist, so a caller cannot learn which ids belong to other clients.
   */
  remove(id: string, caller?: string): boolean {
    const found = this.subscriptions.get(id);
    if (!found || (found.owner !== undefined && found.owner !== caller)) return false;
    return this.subscriptions.delete(id);
  }

  /**
   * Sends the event to every subscription that wants it, without holding up the caller: an order is
   * decided whether or not a receiver is up. Resolves when every delivery has succeeded or given up.
   */
  async deliver(type: WebhookEvent, data: unknown, now = () => Date.now()): Promise<void> {
    const targets = [...this.subscriptions.values()].filter((s) => s.events.includes(type));
    await Promise.all(targets.map((s) => this.deliverOne(s, type, data, now)));
  }

  private async deliverOne(
    subscription: Subscription,
    type: WebhookEvent,
    data: unknown,
    now: () => number,
  ): Promise<void> {
    const id = `msg_${randomUUID()}`;
    const body = JSON.stringify({ type, timestamp: new Date(now()).toISOString(), data });
    for (let attempt = 1; attempt <= this.retryDelaysMs.length + 1; attempt++) {
      // A fresh timestamp each try, so a receiver's replay window does not refuse a late retry.
      const timestamp = Math.floor(now() / 1000);
      let status: number | undefined;
      let error: string | undefined;
      try {
        status = await this.post(
          subscription.url,
          {
            'webhook-id': id,
            'webhook-timestamp': String(timestamp),
            'webhook-signature': sign(subscription.secret, id, timestamp, body),
          },
          body,
        );
        if (status >= 200 && status < 300) return;
        // 4xx other than 408 and 429 means the receiver refuses this message; trying again won't help.
        if (status < 500 && status !== 408 && status !== 429) break;
      } catch (e) {
        error = (e as Error).message;
      }
      this.log('webhook delivery failed', {
        webhookId: subscription.id,
        messageId: id,
        attempt,
        status,
        error,
      });
      const delay = this.retryDelaysMs[attempt - 1];
      if (delay === undefined) break;
      await this.wait(delay);
    }
    this.log('webhook delivery given up', { webhookId: subscription.id, messageId: id, type });
  }
}
