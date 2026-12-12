import { placedOrder, type PlacedOrder } from './contract';
import type { AuditEvent, Outcome } from './db';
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
  /** Stores the order and reserves its stock in one step (db.ts saveOrder). */
  saveOrder(order: PlacedOrder): Promise<Outcome>;
  /** One audit line; a second line of the same kind for the same order is a no-op (db.ts). */
  recordAudit(event: Omit<AuditEvent, 'at'>): Promise<void>;
  /** One Kafka message on `topic`, keyed by `key`. */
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

  /** The audit line, the Kafka and RabbitMQ events and the webhooks for a decided order. */
  async function announce(order: PlacedOrder, outcome: Exclude<Outcome, { kind: 'duplicate' }>) {
    if (outcome.kind === 'confirmed') {
      await ports.recordAudit({ orderId: order.id, event: 'confirmed' });
      const event = confirmedEvent(order);
      await ports.publish(TOPICS.confirmed, order.id, event);
      await ports.notifier.publish(ROUTING_KEYS.confirmed, order.id, event, ports.messageHeaders());
      ports.deliverWebhook('order.confirmed', event);
    } else {
      await ports.recordAudit({ orderId: order.id, event: 'rejected', detail: outcome.reason });
      const event = rejectedEvent(order, outcome.reason);
      await ports.publish(TOPICS.rejected, order.id, event);
      await ports.notifier.publish(ROUTING_KEYS.rejected, order.id, event, ports.messageHeaders());
      ports.deliverWebhook('order.rejected', event);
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
      await ports.notifier.publish(
        ROUTING_KEYS.deadLettered,
        key ?? 'unknown',
        event,
        ports.messageHeaders(),
      );
      ports.metrics.processed('invalid');
      ports.log('order rejected to DLQ', { key, reason });
      return;
    }
    const order = parsed.data;
    await ports.recordAudit({ orderId: order.id, event: 'received' });
    const outcome = await ports.saveOrder(order);
    ports.metrics.processed(outcome.kind);
    if (outcome.kind === 'duplicate') {
      ports.log('duplicate order ignored', { orderId: order.id });
      return;
    }
    // The database has committed the decision, so announcing it is retried here on its own. A retry
    // of the whole message would find the order saved, count it as a duplicate and never announce it:
    // an order stored as confirmed with no audit line and no event (found by the chaos spec).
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
