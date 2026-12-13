import { placedOrder, type PlacedOrder } from './contract';
import type { AuditEvent, Decision, Outcome, SaveOptions } from './db';
import type { OutboxEntry } from './outbox';
import type { Authorisation, OrderToPay } from './payments';
import { confirmedEvent, deadLetterEvent, rejectedEvent } from './events';
import type { Notifier } from './notifications';
import { ROUTING_KEYS } from './notifications';
import { TOPICS } from './config';
import { retryTransient, type RetryOptions } from './resilience';

/**
 * What the order flow needs from the world, so that main.ts can hand it Postgres, MongoDB, Kafka and
 * RabbitMQ and the component tests can hand it in-memory stand-ins. Nothing here opens a connection
 * or starts a server when it is imported, which is why the metrics come in as plain functions too:
 * importing metrics.ts would bind the Prometheus port.
 */
export interface OrderFlowPorts {
  /**
   * Stores the order and reserves its stock in one step, and writes the announcements of the decision
   * to the outbox in the same transaction (db.ts saveOrder).
   */
  saveOrder(order: PlacedOrder, options: SaveOptions): Promise<Outcome>;
  /** The payment gateway (payments.ts); absent when PAYMENT_URL is unset, and orders are not paid for. */
  payments?: { authorise(order: OrderToPay): Promise<Authorisation> };
  /** Tells the outbox relay there is something to send (main.ts: relay.kick()). */
  outboxReady(): Promise<void> | void;
  /** One audit line; a second line of the same kind for the same order is a no-op (db.ts). */
  recordAudit(event: Omit<AuditEvent, 'at'>): Promise<void>;
  /** One Kafka message on `topic`, keyed by `key`: only for the dead-letter topic, which has no state to keep in step. */
  publish(topic: string, key: string, value: unknown): Promise<unknown>;
  notifier: Pick<Notifier, 'publish'>;
  /** Fire-and-forget webhook delivery (webhooks.ts); the flow never waits for it. */
  deliverWebhook(type: 'order.confirmed' | 'order.rejected', data: unknown): void;
  /** Trace and request-id headers for everything published while handling this message. */
  messageHeaders(): Record<string, string>;
  log(message: string, extra?: Record<string, unknown>): void;
  metrics: {
    processed(outcome: Outcome['kind'] | 'invalid'): void;
    retried(): void;
    seconds(seconds: number, outcome: Outcome['kind']): void;
  };
  /** How long announcing a decided order is retried while a dependency is down, and how to wait. */
  retry: Pick<RetryOptions, 'maxMs' | 'firstPauseMs' | 'sleep'>;
  now?: () => number;
}

export interface OrderFlow {
  /** One message from orders.placed, start to finish. */
  handle(raw: string | undefined, key: string | undefined): Promise<void>;
}

/** The order service's main job: a message on orders.placed in, a decision stored and announced out. */
export function createOrderFlow(ports: OrderFlowPorts): OrderFlow {
  const now = ports.now ?? (() => performance.now());

  /**
   * The announcements of a decision, as outbox rows written in the order's own transaction: the Kafka
   * event, the RabbitMQ notification, and, when the payment was authorised but the order then
   * rejected (no stock), the void that undoes the payment: the saga's compensation.
   */
  function effectsOf(
    order: PlacedOrder,
    decision: Decision,
    payment: Authorisation | undefined,
  ): OutboxEntry[] {
    const headers = ports.messageHeaders();
    const confirmed = decision.kind === 'confirmed';
    const event = confirmed ? confirmedEvent(order) : rejectedEvent(order, decision.reason);
    const entries: OutboxEntry[] = [
      {
        kind: 'kafka',
        headers,
        payload: { topic: confirmed ? TOPICS.confirmed : TOPICS.rejected, key: order.id, value: event },
      },
      {
        kind: 'rabbit',
        headers,
        payload: {
          routingKey: confirmed ? ROUTING_KEYS.confirmed : ROUTING_KEYS.rejected,
          messageId: order.id,
          value: event,
        },
      },
    ];
    if (!confirmed && payment?.kind === 'approved')
      entries.push({
        kind: 'payment-void',
        headers,
        payload: { authorisationId: payment.authorisationId, orderId: order.id },
      });
    return entries;
  }

  /** What follows the commit and is not in the outbox: the audit line (MongoDB) and the webhooks. */
  async function announce(order: PlacedOrder, decision: Decision) {
    if (decision.kind === 'confirmed') {
      await ports.recordAudit({ orderId: order.id, event: 'confirmed' });
      ports.deliverWebhook('order.confirmed', confirmedEvent(order));
    } else {
      await ports.recordAudit({ orderId: order.id, event: 'rejected', detail: decision.reason });
      ports.deliverWebhook('order.rejected', rejectedEvent(order, decision.reason));
    }
  }

  async function handle(raw: string | undefined, key: string | undefined): Promise<void> {
    const started = now();
    let json: unknown;
    try {
      json = JSON.parse(raw ?? '');
    } catch {
      json = undefined;
    }
    const parsed = placedOrder.safeParse(json);
    if (!parsed.success) {
      const reason = json === undefined ? 'not JSON' : parsed.error.issues.map((i) => i.message).join('; ');
      const event = deadLetterEvent(reason, raw);
      await ports.publish(TOPICS.deadLetter, key ?? 'unknown', event);
      // The DLQ topic is the record; the RabbitMQ copy is a courtesy that must not stop the consumer.
      await ports.notifier
        .publish(ROUTING_KEYS.deadLettered, key ?? 'unknown', event, ports.messageHeaders())
        .catch(() => undefined);
      ports.metrics.processed('invalid');
      ports.log('order rejected to DLQ', { key, reason });
      return;
    }
    const order = parsed.data;
    await ports.recordAudit({ orderId: order.id, event: 'received' });
    // The saga's first step: authorise the payment (idempotent on the order id, so a redelivered
    // message asks again safely). A decline, or a gateway that cannot answer, rejects the order
    // without touching stock.
    const payment = ports.payments ? await ports.payments.authorise(order) : undefined;
    const outcome = await ports.saveOrder(order, {
      ...(payment && payment.kind !== 'approved' ? { rejectedBecause: payment.reason } : {}),
      effects: (decision) => effectsOf(order, decision, payment),
    });
    ports.metrics.processed(outcome.kind);
    if (outcome.kind === 'duplicate') {
      ports.log('duplicate order ignored', { orderId: order.id });
      return;
    }
    // The events are in the outbox, committed with the decision; the relay sends them.
    await ports.outboxReady();
    // The audit line is retried here on its own: a retry of the whole message would find the order
    // saved, count it as a duplicate and never write it (found by the chaos spec).
    await retryTransient(() => announce(order, outcome), {
      ...ports.retry,
      onRetry: (error, attempt) => {
        ports.metrics.retried();
        ports.log('dependency unavailable; retrying the announcement', {
          orderId: order.id,
          error: (error as Error).message,
          attempt,
        });
      },
    });
    ports.metrics.seconds((now() - started) / 1000, outcome.kind);
    ports.log(`order ${outcome.kind}`, { orderId: order.id });
  }

  return { handle };
}
