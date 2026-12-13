import type { PlacedOrder } from '../../src/contract';
import type { AuditEvent, Outcome, SaveOptions } from '../../src/db';
import type { OrderFlowPorts } from '../../src/order-flow';
import { MemoryOutboxStore, OutboxRelay } from '../../src/outbox';
import type { Authorisation, OrderToPay } from '../../src/payments';

/**
 * In-memory stand-ins for everything the order service talks to, for the component tests. The shop
 * keeps the database's rules that the flow depends on (one row per order id, all-or-nothing stock
 * reservation, the same rejection reasons, one audit line of each kind per order, outbox rows written
 * with the decision or not at all), so a test can check what the service decided without Postgres,
 * MongoDB, Kafka or RabbitMQ running. The outbox is the service's own relay over an in-memory store.
 */
export class InMemoryShop {
  readonly orders = new Map<string, { status: 'confirmed' | 'rejected'; reason?: string }>();
  readonly audit: Omit<AuditEvent, 'at'>[] = [];
  readonly outbox = new MemoryOutboxStore();
  private readonly stock = new Map<string, number>();

  constructor(stock: Record<string, number>) {
    for (const [sku, count] of Object.entries(stock)) this.stock.set(sku, count);
  }

  stockOf(sku: string): number | undefined {
    return this.stock.get(sku);
  }

  async saveOrder(order: PlacedOrder, options: SaveOptions = {}): Promise<Outcome> {
    if (this.orders.has(order.id)) return { kind: 'duplicate' };
    const left = new Map(this.stock);
    let reason: string | undefined = options.rejectedBecause;
    // The same order as db.ts (by SKU), so the first line that fails is the one Postgres would name.
    for (const line of reason ? [] : [...order.lines].sort((a, b) => a.sku.localeCompare(b.sku))) {
      const have = left.get(line.sku);
      if (have === undefined) reason = `unknown sku ${line.sku}`;
      else if (have < line.quantity)
        reason = `insufficient stock for ${line.sku}: wanted ${line.quantity}, have ${have}`;
      else left.set(line.sku, have - line.quantity);
      if (reason) break;
    }
    if (reason) {
      this.orders.set(order.id, { status: 'rejected', reason });
      this.outbox.add(options.effects?.({ kind: 'rejected', reason }) ?? []);
      return { kind: 'rejected', reason };
    }
    for (const [sku, count] of left) this.stock.set(sku, count);
    this.orders.set(order.id, { status: 'confirmed' });
    this.outbox.add(options.effects?.({ kind: 'confirmed' }) ?? []);
    return { kind: 'confirmed' };
  }

  async recordAudit(event: Omit<AuditEvent, 'at'>): Promise<void> {
    if (this.audit.some((a) => a.orderId === event.orderId && a.event === event.event)) return;
    this.audit.push(event);
  }
}

export interface Sent {
  to: string;
  key: string;
  value: unknown;
  headers?: Record<string, string>;
}

/** Everything the flow sent out, on Kafka, RabbitMQ and webhooks, and what it counted and logged. */
export class Outbox {
  readonly kafka: Sent[] = [];
  readonly rabbit: Sent[] = [];
  readonly webhooks: { type: string; data: unknown }[] = [];
  readonly processed: string[] = [];
  readonly timed: string[] = [];
  readonly logs: string[] = [];
  readonly voids: { authorisationId: string; orderId: string }[] = [];
  readonly authorisations: OrderToPay[] = [];
  retries = 0;
  /** Outbox sends that failed and will be tried again. */
  relayFailures = 0;
  /** The next publishes to Kafka that fail, each with the error given, as when the broker is down. */
  readonly kafkaFailures: Error[] = [];
  /** While set, every publish to Kafka fails with this error. */
  kafkaBroken: Error | undefined;
  /** What the payment gateway answers; undefined leaves payments out, as when PAYMENT_URL is unset. */
  payment: ((order: OrderToPay) => Authorisation) | undefined;
  /** Runs the outbox relay until nothing more can be sent now (set by ports()). */
  flush: () => Promise<void> = async () => undefined;

  on(topic: string): unknown[] {
    return this.kafka.filter((m) => m.to === topic).map((m) => m.value);
  }
}

/** A Node socket error, which resilience.ts treats as a dependency that is down for a while. */
export const connectionRefused = (): Error =>
  Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

export const HEADERS = {
  traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
  'x-request-id': 'component-1',
};

/** The flow's ports, wired to one shop and one outbox. Retries never wait. */
export function ports(shop: InMemoryShop, out: Outbox): OrderFlowPorts {
  const publish = async (topic: string, key: string, value: unknown) => {
    const failure = out.kafkaBroken ?? out.kafkaFailures.shift();
    if (failure) throw failure;
    out.kafka.push({ to: topic, key, value });
  };
  const relay = new OutboxRelay(shop.outbox, {
    handlers: {
      kafka: async (row) => {
        const { topic, key, value } = row.payload as { topic: string; key: string; value: unknown };
        await publish(topic, key, value);
      },
      rabbit: async (row) => {
        const { routingKey, messageId, value } = row.payload as {
          routingKey: string;
          messageId: string;
          value: unknown;
        };
        out.rabbit.push({ to: routingKey, key: messageId, value, headers: row.headers });
      },
      'payment-void': async (row) => {
        out.voids.push(row.payload as { authorisationId: string; orderId: string });
      },
    },
    // No waiting between attempts: a component test does not sit out a backoff.
    backoffMs: () => 0,
    onFailed: () => out.relayFailures++,
  });
  // A few rounds, so failures that clear on their own (kafkaFailures) are sent within the same call.
  out.flush = async () => {
    for (let round = 0; round < 5 && shop.outbox.pending.length; round++) await relay.drain();
  };
  return {
    saveOrder: (order, options) => shop.saveOrder(order, options),
    recordAudit: (event) => shop.recordAudit(event),
    publish,
    ...(out.payment
      ? {
          payments: {
            authorise: async (order: OrderToPay) => {
              out.authorisations.push(order);
              return out.payment!(order);
            },
          },
        }
      : {}),
    outboxReady: () => out.flush(),
    notifier: {
      publish: async (routingKey, messageId, body, headers) => {
        out.rabbit.push({ to: routingKey, key: messageId, value: body, headers });
      },
    },
    deliverWebhook: (type, data) => out.webhooks.push({ type, data }),
    messageHeaders: () => ({ ...HEADERS }),
    log: (message) => out.logs.push(message),
    metrics: {
      processed: (outcome) => out.processed.push(outcome),
      retried: () => out.retries++,
      seconds: (_seconds, outcome) => out.timed.push(outcome),
    },
    retry: { maxMs: 60_000, firstPauseMs: 1, sleep: async () => undefined },
  };
}
