import { anOrder, type Order } from '@aiqa/test-data-engine';
import type { APIRequestContext } from '@playwright/test';
import { metricValue } from '../../src/metrics';
import { stack } from '../../src/stack';
import { Toxiproxy } from '../../src/toxiproxy';
import { header, WireMock } from '../../src/wiremock';
import { expect, freshProducts, test } from '../../src/fixtures';

// The payment saga and the gateway's resilience, against the whole stack. The gateway is WireMock
// (infrastructure/docker/wiremock/mappings/payments.json) behind Toxiproxy's `payments` proxy, so a
// spec can slow it down, cut it off or make it reset a connection. The order service puts a timeout,
// retries, a circuit breaker and a bulkhead around each call (apps/order-service/src/payments.ts).
//
// These run in the "faults" project, one at a time after the other data suites: an open circuit
// rejects every order the service handles. Each test leaves the gateway healed and the circuit
// closed, pass or fail (afterEach).

const toxiproxy = stack.toxiproxyUrl ? new Toxiproxy(stack.toxiproxyUrl) : undefined;
const wiremock = stack.wiremockUrl ? new WireMock(stack.wiremockUrl) : undefined;

/** Test customers the gateway stub answers in a fixed way (wiremock/README.md). Not real people. */
const DECLINED_CUSTOMER = { id: '00000000-0000-4000-8000-000000000051' };
const AUTHORISATIONS = '/payments/authorisations';

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

const decided = (service: APIRequestContext, id: string) => async () => {
  const res = await service.get(`/orders/${id}`);
  if (res.status() !== 200) return undefined;
  const { status, rejectionReason } = (await res.json()) as {
    status: string;
    rejectionReason?: string | null;
  };
  return { status, reason: rejectionReason ?? undefined };
};

const metric = async (service: APIRequestContext, name: string) =>
  metricValue(await (await service.get(stack.metricsUrl)).text(), name);

/** The authorisation requests WireMock was sent for one order (all retries included). */
const authorisationsFor = async (orderId: string) =>
  (await wiremock!.received('POST', AUTHORISATIONS)).filter((r) => r.body.includes(orderId));

test.describe('Payment saga and gateway faults', { tag: ['@flow', '@resilience'] }, () => {
  const stubs: string[] = [];

  test.beforeEach(async ({ service }) => {
    test.skip(!toxiproxy || !wiremock, 'Toxiproxy or WireMock is not part of this stack');
    await expect.poll(() => toxiproxy!.isUp(), { message: 'Toxiproxy answers' }).toBe(true);
    await expect.poll(() => wiremock!.isUp(), { message: 'WireMock answers' }).toBe(true);
    const proxies = (await (await fetch(`${stack.toxiproxyUrl}/proxies`)).json()) as Record<string, unknown>;
    test.skip(!('payments' in proxies), 'the order service is not wired to a payment gateway');
    expect(await metric(service, 'payment_circuit_state'), 'the circuit starts closed').toBe(0);
  });

  test.afterEach(async ({ service, seed, stockProducts }) => {
    await toxiproxy?.heal('payments');
    for (const id of stubs.splice(0)) await wiremock?.remove(id);
    // An open circuit lets one trial call through once its pause is over; keep placing an order until
    // one is confirmed, so the next spec starts with the circuit closed.
    if ((await metric(service, 'payment_circuit_state')) !== 0) {
      const products = await stockProducts(freshProducts(seed + 900, 1, { stock: 1000 }));
      let attempt = 0;
      await expect
        .poll(
          async () => {
            const order = anOrder(seed + 1000 + attempt++)
              .from(products)
              .build();
            await service.post('/orders', { data: body(order) });
            await expect.poll(decided(service, order.id), { timeout: 15_000 }).toBeDefined();
            return metric(service, 'payment_circuit_state');
          },
          { timeout: 60_000, intervals: [1000], message: 'the payment circuit closes again' },
        )
        .toBe(0);
    }
  });

  test("a declined payment rejects the order with the bank's reason, and no stock moves", async ({
    db,
    service,
    seed,
    stockProducts,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1, { stock: 5 }));
    const order = anOrder(seed).from([product!]).forCustomer(DECLINED_CUSTOMER).build();

    expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
    await expect
      .poll(decided(service, order.id))
      .toEqual({ status: 'rejected', reason: 'payment declined: Insufficient funds (51)' });

    const { rows } = await db.query<{ stock: number }>('SELECT stock FROM products WHERE sku = $1', [
      product!.sku,
    ]);
    expect(rows).toEqual([{ stock: 5 }]);
    // Nothing was authorised, so the saga has nothing to give back.
    expect(await wiremock!.received('POST', `${AUTHORISATIONS}/none/void`)).toEqual([]);
  });

  test('a payment approved for an order the shop cannot fill is given back (compensation)', async ({
    db,
    service,
    seed,
    stockProducts,
  }) => {
    const products = await stockProducts(freshProducts(seed, 1, { stock: 0 }));
    const order = anOrder(seed).from(products).build();
    const voidPath = `${AUTHORISATIONS}/auth-${order.id}/void`;

    expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
    await expect.poll(async () => (await decided(service, order.id)())?.status).toBe('rejected');

    // The void went out through the outbox, keyed so that a resend is the same request to the bank.
    await expect.poll(async () => (await wiremock!.received('POST', voidPath)).length).toBe(1);
    const [voidCall] = await wiremock!.received('POST', voidPath);
    expect(header(voidCall!, 'idempotency-key')).toBe(`void-${order.id}`);

    // The decision and its three announcements were written together and have all been sent.
    await expect
      .poll(
        async () =>
          (
            await db.query<{ kind: string; sent: boolean }>(
              `SELECT kind, sent_at IS NOT NULL AS sent FROM outbox
               WHERE payload->>'key' = $1 OR payload->>'messageId' = $1 OR payload->>'orderId' = $1 ORDER BY id`,
              [order.id],
            )
          ).rows,
      )
      .toEqual([
        { kind: 'kafka', sent: true },
        { kind: 'rabbit', sent: true },
        { kind: 'payment-void', sent: true },
      ]);
  });

  test('a connection reset on the first try is retried, and the order is paid for once', async ({
    service,
    seed,
    stockProducts,
  }) => {
    // Priority 5 beats the default approval (10): the first authorisation resets, then the scenario
    // moves on and the default stub answers.
    stubs.push(
      await wiremock!.stub({
        method: 'POST',
        urlPath: AUTHORISATIONS,
        response: { fault: 'CONNECTION_RESET_BY_PEER' },
        scenario: { name: `reset-${seed}`, state: 'Started', next: 'reset-once' },
      }),
    );
    const order = anOrder(seed)
      .from(await stockProducts(freshProducts(seed, 1, { stock: 5 })))
      .build();

    expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
    await expect.poll(async () => (await decided(service, order.id)())?.status).toBe('confirmed');

    const calls = await authorisationsFor(order.id);
    expect(calls).toHaveLength(2);
    // Both tries carry the order id as idempotency key, so the bank can tell a retry from a new payment.
    expect(calls.map((c) => header(c, 'idempotency-key'))).toEqual([order.id, order.id]);
  });

  test('a gateway slower than the timeout opens the circuit, and then no calls are made', async ({
    service,
    seed,
    stockProducts,
  }) => {
    test.setTimeout(120_000);
    const products = await stockProducts(freshProducts(seed, 1, { stock: 100 }));
    const place = async (n: number) => {
      const order = anOrder(seed + n)
        .from(products)
        .build();
      expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
      return order;
    };

    // PAYMENT_TIMEOUT_MS is 1000 in the stack, so every call times out; five failures open the circuit.
    await toxiproxy!.add('payments', 'slow', { type: 'latency', attributes: { latency: 1500 } });
    const slow = [await place(1), await place(2)];
    // Rejected, not left waiting: by a timeout, or by the circuit once the fifth failure opened it
    // (the two orders may be handled at once, on different partitions).
    for (const order of slow)
      await expect.poll(decided(service, order.id), { timeout: 30_000 }).toEqual({
        status: 'rejected',
        reason: expect.stringMatching(
          /^payment service unavailable \((no answer within 1000 ms|circuit-open)\)$/,
        ),
      });
    await expect.poll(() => metric(service, 'payment_circuit_state')).toBe(2);

    // While it is open the service refuses at once instead of waiting on a gateway it knows is down.
    const refused = await place(3);
    await expect
      .poll(decided(service, refused.id))
      .toEqual({ status: 'rejected', reason: 'payment service unavailable (circuit-open)' });
    expect(await authorisationsFor(refused.id), 'no call reached the gateway').toEqual([]);
    // Never more calls in flight than PAYMENT_MAX_CONCURRENT allows.
    expect(await metric(service, 'payment_bulkhead_peak')).toBeLessThanOrEqual(8);
  });
});
