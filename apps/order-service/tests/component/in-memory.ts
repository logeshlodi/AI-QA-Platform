import type { PlacedOrder } from '../../src/contract';
import type { AuditEvent, Outcome } from '../../src/db';
import type { OrderFlowPorts } from '../../src/order-flow';

/**
 * In-memory stand-ins for everything the order service talks to, for the component tests. The shop
 * keeps the database's rules that the flow depends on (one row per order id, all-or-nothing stock
 * reservation, the same rejection reasons, one audit line of each kind per order), so a test can
 * check what the service decided without Postgres, MongoDB, Kafka or RabbitMQ running.
 */
export class InMemoryShop {
  readonly orders = new Map<string, { status: 'confirmed' | 'rejected'; reason?: string }>();
  readonly audit: Omit<AuditEvent, 'at'>[] = [];
  private readonly stock = new Map<string, number>();

  constructor(stock: Record<string, number>) {
    for (const [sku, count] of Object.entries(stock)) this.stock.set(sku, count);
  }

  stockOf(sku: string): number | undefined {
    return this.stock.get(sku);
  }

  async saveOrder(order: PlacedOrder): Promise<Outcome> {
    if (this.orders.has(order.id)) return { kind: 'duplicate' };
    const left = new Map(this.stock);
    let reason: string | undefined;
    // The same order as db.ts (by SKU), so the first line that fails is the one Postgres would name.
    for (const line of [...order.lines].sort((a, b) => a.sku.localeCompare(b.sku))) {
      const have = left.get(line.sku);
      if (have === undefined) reason = `unknown sku ${line.sku}`;
      else if (have < line.quantity)
        reason = `insufficient stock for ${line.sku}: wanted ${line.quantity}, have ${have}`;
      else left.set(line.sku, have - line.quantity);
      if (reason) break;
    }
    if (reason) {
      this.orders.set(order.id, { status: 'rejected', reason });
      return { kind: 'rejected', reason };
    }
    for (const [sku, count] of left) this.stock.set(sku, count);
    this.orders.set(order.id, { status: 'confirmed' });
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
  retries = 0;
  /** The next publishes to Kafka that fail, each with the error given, as when the broker is down. */
  readonly kafkaFailures: Error[] = [];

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
  return {
    saveOrder: (order) => shop.saveOrder(order),
    recordAudit: (event) => shop.recordAudit(event),
    publish: async (topic, key, value) => {
      const failure = out.kafkaFailures.shift();
      if (failure) throw failure;
      out.kafka.push({ to: topic, key, value });
    },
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
