import { beforeEach, describe, expect, it } from 'vitest';
import { TOPICS } from '../../src/config';
import type { PlacedOrder } from '../../src/contract';
import { orderConfirmed, orderDeadLettered, orderRejected } from '../../src/events';
import { ROUTING_KEYS } from '../../src/notifications';
import { createOrderFlow, type OrderFlow } from '../../src/order-flow';
import type { Authorisation } from '../../src/payments';
import { connectionRefused, HEADERS, InMemoryShop, Outbox, ports } from './in-memory';

/**
 * Component tests for the order service: the whole of its order handling, from a message on
 * orders.placed to the stored decision and every event it sends, run in one process with in-memory
 * stand-ins for Postgres, MongoDB, Kafka and RabbitMQ (in-memory.ts). They sit between the unit
 * tests, which check one function, and the data suite, which needs the Docker stack: here the
 * service's own behaviour is checked on every commit, in milliseconds.
 */

const CUSTOMER = '6a3c1e8e-2f4b-4d8a-9b1c-1f0e2d3c4b5a';
const order = (id: string, lines: PlacedOrder['lines']): PlacedOrder => ({
  id,
  customerId: CUSTOMER,
  currency: 'USD',
  totalCents: lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0),
  lines,
});
const message = (o: unknown) => JSON.stringify(o);

let shop: InMemoryShop;
let out: Outbox;
let flow: OrderFlow;

beforeEach(() => {
  shop = new InMemoryShop({ 'MUG-01': 5, 'TEE-02': 1 });
  out = new Outbox();
  flow = createOrderFlow(ports(shop, out));
});

describe('an order the shop can fill', () => {
  const placed = order('0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11', [
    { sku: 'MUG-01', quantity: 2, unitPriceCents: 1200 },
    { sku: 'TEE-02', quantity: 1, unitPriceCents: 2500 },
  ]);

  it('is confirmed and its stock reserved', async () => {
    await flow.handle(message(placed), placed.id);
    expect(shop.orders.get(placed.id)).toEqual({ status: 'confirmed' });
    expect(shop.stockOf('MUG-01')).toBe(3);
    expect(shop.stockOf('TEE-02')).toBe(0);
  });

  it('is audited as received, then confirmed', async () => {
    await flow.handle(message(placed), placed.id);
    expect(shop.audit).toEqual([
      { orderId: placed.id, event: 'received' },
      { orderId: placed.id, event: 'confirmed' },
    ]);
  });

  it('is announced once on Kafka, RabbitMQ and webhooks, in the shape the consumers agreed', async () => {
    await flow.handle(message(placed), placed.id);
    const event = { orderId: placed.id, totalCents: 4900 };
    expect(out.on(TOPICS.confirmed)).toEqual([event]);
    expect(orderConfirmed.parse(out.on(TOPICS.confirmed)[0])).toEqual(event);
    expect(out.kafka.map((m) => m.key)).toEqual([placed.id]);
    expect(out.rabbit).toEqual([
      { to: ROUTING_KEYS.confirmed, key: placed.id, value: event, headers: HEADERS },
    ]);
    expect(out.webhooks).toEqual([{ type: 'order.confirmed', data: event }]);
  });

  it('is counted and timed as confirmed', async () => {
    await flow.handle(message(placed), placed.id);
    expect(out.processed).toEqual(['confirmed']);
    expect(out.timed).toEqual(['confirmed']);
  });
});

describe('an order the shop cannot fill', () => {
  it('is rejected when a line wants more than is in stock, and no stock moves', async () => {
    const placed = order('1c7e5b61-7b4a-4f9b-8b4a-4b9c6a2a4d22', [
      { sku: 'MUG-01', quantity: 1, unitPriceCents: 1200 },
      { sku: 'TEE-02', quantity: 2, unitPriceCents: 2500 },
    ]);
    await flow.handle(message(placed), placed.id);
    const reason = 'insufficient stock for TEE-02: wanted 2, have 1';
    expect(shop.orders.get(placed.id)).toEqual({ status: 'rejected', reason });
    expect(shop.stockOf('MUG-01')).toBe(5);
    expect(orderRejected.parse(out.on(TOPICS.rejected)[0])).toEqual({ orderId: placed.id, reason });
    expect(out.on(TOPICS.confirmed)).toEqual([]);
    expect(out.rabbit.map((m) => m.to)).toEqual([ROUTING_KEYS.rejected]);
    expect(out.webhooks.map((w) => w.type)).toEqual(['order.rejected']);
    expect(shop.audit.at(-1)).toEqual({ orderId: placed.id, event: 'rejected', detail: reason });
  });

  it('is rejected when it names a product the shop does not sell', async () => {
    const placed = order('2d8f6c72-8c5b-4a0c-9c5b-5c0d7b3b5e33', [
      { sku: 'HAT-99', quantity: 1, unitPriceCents: 900 },
    ]);
    await flow.handle(message(placed), placed.id);
    expect(out.on(TOPICS.rejected)).toEqual([{ orderId: placed.id, reason: 'unknown sku HAT-99' }]);
  });
});

describe('a message delivered twice', () => {
  it('is decided and announced only once', async () => {
    const placed = order('3e907d83-9d6c-4b1d-8d6c-6d1e8c4c6f44', [
      { sku: 'MUG-01', quantity: 1, unitPriceCents: 1200 },
    ]);
    await flow.handle(message(placed), placed.id);
    await flow.handle(message(placed), placed.id);
    expect(shop.stockOf('MUG-01')).toBe(4);
    expect(out.on(TOPICS.confirmed)).toHaveLength(1);
    expect(out.rabbit).toHaveLength(1);
    expect(out.processed).toEqual(['confirmed', 'duplicate']);
    expect(shop.audit.filter((a) => a.event === 'received')).toHaveLength(1);
  });
});

describe('a message the service cannot read', () => {
  it('goes to the dead-letter topic with its payload when it is not JSON, and nothing is stored', async () => {
    await flow.handle('{"id": ', 'key-7');
    expect(out.on(TOPICS.deadLetter)).toEqual([{ reason: 'not JSON', payload: '{"id": ' }]);
    expect(out.kafka[0]?.key).toBe('key-7');
    expect(out.rabbit.map((m) => m.to)).toEqual([ROUTING_KEYS.deadLettered]);
    expect(shop.orders.size).toBe(0);
    expect(shop.audit).toEqual([]);
    expect(out.processed).toEqual(['invalid']);
  });

  it('goes to the dead-letter topic with the reason when its total does not match its lines', async () => {
    const placed = {
      ...order('4fa18e94-ae7d-4c2e-9e7d-7e2f9d5d7a55', [
        { sku: 'MUG-01', quantity: 1, unitPriceCents: 1200 },
      ]),
      totalCents: 1,
    };
    await flow.handle(message(placed), undefined);
    const event = orderDeadLettered.parse(out.on(TOPICS.deadLetter)[0]);
    expect(event.reason).toBe('totalCents does not match the lines');
    expect(out.kafka[0]?.key).toBe('unknown');
    expect(shop.stockOf('MUG-01')).toBe(5);
  });
});

describe('Kafka going away while an order is announced', () => {
  const placed = order('5ab29fa5-bf8e-4d3f-8f8e-8f3a0e6e8b66', [
    { sku: 'MUG-01', quantity: 1, unitPriceCents: 1200 },
  ]);

  it('keeps the event in the outbox until Kafka is back, and announces the order exactly once', async () => {
    out.kafkaFailures.push(connectionRefused(), connectionRefused());
    await flow.handle(message(placed), placed.id);
    expect(out.relayFailures).toBe(2);
    expect(out.on(TOPICS.confirmed)).toEqual([{ orderId: placed.id, totalCents: 1200 }]);
    expect(out.rabbit).toHaveLength(1);
    expect(shop.audit.filter((a) => a.event === 'confirmed')).toHaveLength(1);
    expect(shop.stockOf('MUG-01')).toBe(4);
    expect(shop.outbox.pending).toEqual([]);
  });

  it('stores the decision and its event together, so an event that cannot go yet is not lost', async () => {
    out.kafkaBroken = new Error('record too large');
    await flow.handle(message(placed), placed.id);
    expect(shop.orders.get(placed.id)).toEqual({ status: 'confirmed' });
    expect(out.on(TOPICS.confirmed)).toEqual([]);
    // The RabbitMQ notification waits behind it: events leave in the order they were decided.
    expect(shop.outbox.pending.map((r) => [r.kind, r.lastError])).toEqual([
      ['kafka', 'record too large'],
      ['rabbit', undefined],
    ]);

    out.kafkaBroken = undefined;
    await out.flush();
    expect(out.on(TOPICS.confirmed)).toEqual([{ orderId: placed.id, totalCents: 1200 }]);
    expect(out.rabbit).toHaveLength(1);
  });
});

describe('an order that is paid for (the payment saga)', () => {
  const placed = order('7d1e3f40-0c55-4a3b-9e7c-2b1a0f9e8d77', [
    { sku: 'MUG-01', quantity: 2, unitPriceCents: 1200 },
  ]);
  const tooMany = order('8e2f4a51-1d66-4b4c-8f8d-3c2b1a0f9e88', [
    { sku: 'TEE-02', quantity: 3, unitPriceCents: 2500 },
  ]);
  const approve = (o: { id: string }): Authorisation => ({
    kind: 'approved',
    authorisationId: `auth-${o.id.slice(0, 8)}`,
    responseCode: '00',
  });
  const usePayments = (answer: (o: { id: string }) => Authorisation) => {
    out.payment = answer;
    flow = createOrderFlow(ports(shop, out));
  };

  it('asks for the order total before deciding, and confirms when it is approved', async () => {
    usePayments(approve);
    await flow.handle(message(placed), placed.id);
    expect(out.authorisations).toEqual([
      { id: placed.id, customerId: CUSTOMER, currency: 'USD', totalCents: 2400, lines: placed.lines },
    ]);
    expect(shop.orders.get(placed.id)).toEqual({ status: 'confirmed' });
    expect(out.voids).toEqual([]);
  });

  it("is rejected with the bank's reason when the payment is declined, and no stock moves", async () => {
    usePayments(() => ({
      kind: 'declined',
      responseCode: '51',
      reason: 'payment declined (51): insufficient funds',
    }));
    await flow.handle(message(placed), placed.id);
    expect(shop.orders.get(placed.id)).toEqual({
      status: 'rejected',
      reason: 'payment declined (51): insufficient funds',
    });
    expect(out.on(TOPICS.rejected)).toEqual([
      { orderId: placed.id, reason: 'payment declined (51): insufficient funds' },
    ]);
    expect(shop.stockOf('MUG-01')).toBe(5);
    expect(out.voids).toEqual([]); // nothing was taken, so nothing is given back
  });

  it('is rejected, not left waiting, when the gateway cannot answer', async () => {
    usePayments(() => ({ kind: 'unavailable', reason: 'payment gateway unavailable: circuit open' }));
    await flow.handle(message(placed), placed.id);
    expect(shop.orders.get(placed.id)?.status).toBe('rejected');
    expect(shop.stockOf('MUG-01')).toBe(5);
  });

  it('gives the payment back when it was approved but the stock ran out (compensation)', async () => {
    usePayments(approve);
    await flow.handle(message(tooMany), tooMany.id);
    expect(shop.orders.get(tooMany.id)?.status).toBe('rejected');
    expect(out.voids).toEqual([{ authorisationId: 'auth-8e2f4a51', orderId: tooMany.id }]);
  });

  it('a redelivered order is not paid for twice, nor given back twice', async () => {
    usePayments(approve);
    await flow.handle(message(tooMany), tooMany.id);
    await flow.handle(message(tooMany), tooMany.id);
    expect(out.voids).toHaveLength(1);
    expect(out.on(TOPICS.rejected)).toHaveLength(1);
  });
});
