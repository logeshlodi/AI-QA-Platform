import { randomUUID } from 'node:crypto';
import { anOrder, type Order } from '@aiqa/test-data-engine';
import { stack } from '../../src/stack';
import { header, WireMock, type LoggedRequest } from '../../src/wiremock';
import { expect, freshProducts, test } from '../../src/fixtures';

// Webhook ordering. The order service delivers each event on its own and retries a failed one a
// second later (apps/order-service/src/webhooks.ts), so events can arrive out of order, as with every
// webhook sender that retries; Standard Webhooks promises no order either. What a receiver needs is
// enough to put them back in order itself: the body's `timestamp` is when the event happened, and it
// does not change when the delivery is retried (the webhook-timestamp header does, for the signature).

const wiremock = stack.wiremockUrl ? new WireMock(stack.wiremockUrl) : undefined;

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

interface Delivery {
  orderId: string;
  eventAt: string;
  sentAt: number;
  webhookId: string;
  raw: string;
}
const deliveries = (requests: LoggedRequest[], ids: string[]): Delivery[] =>
  requests
    .map((r) => {
      const parsed = JSON.parse(r.body) as { timestamp: string; data?: { orderId?: string } };
      return {
        orderId: parsed.data?.orderId ?? '',
        eventAt: parsed.timestamp,
        sentAt: r.loggedDate,
        webhookId: header(r, 'webhook-id') ?? '',
        raw: r.body,
      };
    })
    .filter((d) => ids.includes(d.orderId))
    .sort((a, b) => a.sentAt - b.sentAt);

test.describe('Webhooks: ordering', { tag: ['@http', '@virtualisation'] }, () => {
  test.beforeEach(async () => {
    test.skip(!wiremock, 'WireMock is not part of this stack');
    await expect.poll(() => wiremock!.isUp(), { message: 'WireMock answers' }).toBe(true);
  });

  test('a retried event arrives after a later one, and its body still says when it happened', async ({
    catalogAdmin,
    service,
    seed,
    stockProducts,
  }) => {
    test.setTimeout(45_000);
    const path = `/hooks/${randomUUID()}`;
    const products = await stockProducts(freshProducts(seed, 1, { stock: 10 }));
    const first = anOrder(seed).from(products).build();
    const second = anOrder(seed + 1)
      .from(products)
      .build();
    const stubs = [
      // Everything is accepted, except the first delivery of the first order, which gets a 503.
      await wiremock!.stub({ method: 'POST', urlPath: path, response: { status: 204 }, priority: 10 }),
      await wiremock!.stub({
        method: 'POST',
        urlPath: path,
        bodyContains: first.id,
        response: { status: 503 },
        priority: 1,
        scenario: { name: `ordering-${path}`, state: 'Started', next: 'refused-once' },
      }),
    ];
    const registered = await catalogAdmin.post('/webhooks', {
      data: { url: `http://${stack.wiremockHost}:8080${path}`, events: ['order.confirmed'] },
    });
    expect(registered.status()).toBe(201);
    const { id } = (await registered.json()) as { id: string };

    try {
      // The first order is decided before the second is placed: the events happen in that order.
      expect((await service.post('/orders', { data: body(first) })).status()).toBe(202);
      await expect
        .poll(async () => deliveries(await wiremock!.received('POST', path), [first.id]).length)
        .toBe(1);
      expect((await service.post('/orders', { data: body(second) })).status()).toBe(202);

      await expect
        .poll(async () => deliveries(await wiremock!.received('POST', path), [first.id, second.id]).length, {
          timeout: 20_000,
        })
        .toBe(3);
      const [refused, other, retried] = deliveries(await wiremock!.received('POST', path), [
        first.id,
        second.id,
      ]);

      // Arrival order: the first order's refused try, the second order, then the first order again.
      expect([refused!.orderId, other!.orderId, retried!.orderId]).toEqual([first.id, second.id, first.id]);
      // The retry is the same message: same id, same body, so the same event time.
      expect(retried!.webhookId).toBe(refused!.webhookId);
      expect(retried!.raw).toBe(refused!.raw);
      // Sorting the delivered events by their body timestamp gives back the order they happened in.
      const accepted = [other!, retried!].sort((a, b) => a.eventAt.localeCompare(b.eventAt));
      expect(accepted.map((d) => d.orderId)).toEqual([first.id, second.id]);
    } finally {
      await catalogAdmin.delete(`/webhooks/${id}`);
      for (const stub of stubs) await wiremock!.remove(stub);
    }
  });
});
