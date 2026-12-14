import { randomUUID } from 'node:crypto';
import { anOrder, type Order } from '@aiqa/test-data-engine';
import { stack } from '../../src/stack';
import { header, WireMock, type LoggedRequest } from '../../src/wiremock';
import { expect, freshProducts, test } from '../../src/fixtures';

// Service virtualisation: WireMock plays the webhook receiver, a third party the order service
// calls. Unlike the receiver in webhooks.spec.ts, it can be told to fail in set ways (a 503 first,
// a reset connection), so these specs check the service's retries without a real partner.

const wiremock = stack.wiremockUrl ? new WireMock(stack.wiremockUrl) : undefined;

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

/** Every webhook delivery is sent to every subscription, so only this order's count. */
const about = (requests: LoggedRequest[], orderId: string) =>
  requests.filter((r) => (JSON.parse(r.body) as { data?: { orderId?: string } }).data?.orderId === orderId);

test.describe(
  'Service virtualisation: a webhook receiver in WireMock',
  { tag: ['@http', '@virtualisation'] },
  () => {
    test.beforeEach(async () => {
      test.skip(!wiremock, 'WireMock is not part of this stack');
      await expect.poll(() => wiremock!.isUp(), { message: 'WireMock answers' }).toBe(true);
    });

    test('a receiver that answers 503 once gets the same message again, with the same id', async ({
      catalogAdmin,
      service,
      seed,
      stockProducts,
    }) => {
      const path = `/hooks/${randomUUID()}`;
      const scenario = `retry-${path}`;
      const order = anOrder(seed)
        .from(await stockProducts(freshProducts(seed, 1, { stock: 5 })))
        .build();
      // Every delivery goes to every subscription, so other tests' orders reach this path too. The
      // 503 matches only this test's order: before, another order could take it, and this one got
      // 204 at once and was never retried.
      const stubs = [
        await wiremock!.stub({ method: 'POST', urlPath: path, response: { status: 204 }, priority: 10 }),
        await wiremock!.stub({
          method: 'POST',
          urlPath: path,
          bodyContains: order.id,
          response: { status: 503 },
          priority: 1,
          scenario: { name: scenario, state: 'Started', next: 'recovered' },
        }),
      ];
      const registered = await catalogAdmin.post('/webhooks', {
        data: { url: `http://${stack.wiremockHost}:8080${path}`, events: ['order.confirmed'] },
      });
      expect(registered.status()).toBe(201);
      const { id } = (await registered.json()) as { id: string };

      try {
        expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);

        // The service waits 1 s before the second try (webhooks.ts).
        await expect
          .poll(async () => about(await wiremock!.received('POST', path), order.id).length, {
            timeout: 20_000,
          })
          .toBe(2);
        const [first, second] = about(await wiremock!.received('POST', path), order.id);
        // A receiver deduplicates on webhook-id, so a retry must carry the same one.
        expect(header(second!, 'webhook-id')).toBe(header(first!, 'webhook-id'));
        expect(second!.body).toBe(first!.body);
      } finally {
        await catalogAdmin.delete(`/webhooks/${id}`);
        for (const stub of stubs) await wiremock!.remove(stub);
      }
    });

    test('a receiver that resets the connection is tried three times, with growing pauses', async ({
      catalogAdmin,
      service,
      seed,
      stockProducts,
    }) => {
      test.setTimeout(45_000);
      const path = `/hooks/${randomUUID()}`;
      const stub = await wiremock!.stub({
        method: 'POST',
        urlPath: path,
        response: { fault: 'CONNECTION_RESET_BY_PEER' },
      });
      const registered = await catalogAdmin.post('/webhooks', {
        data: { url: `http://${stack.wiremockHost}:8080${path}`, events: ['order.confirmed'] },
      });
      expect(registered.status()).toBe(201);
      const { id } = (await registered.json()) as { id: string };

      try {
        const order = anOrder(seed)
          .from(await stockProducts(freshProducts(seed, 1, { stock: 5 })))
          .build();
        expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);

        // Tries at about 0 s, 1 s and 6 s (webhooks.ts), then it gives up.
        await expect
          .poll(async () => about(await wiremock!.received('POST', path), order.id).length, {
            timeout: 25_000,
          })
          .toBe(3);
        // The pauses between tries grow: 1 s, then 5 s.
        const [a, b, c] = about(await wiremock!.received('POST', path), order.id).map((r) => r.loggedDate);
        expect(b! - a!).toBeGreaterThanOrEqual(900);
        expect(c! - b!).toBeGreaterThanOrEqual(4_500);
        // A failing receiver does not hold up the order itself.
        const status = async () =>
          ((await (await service.get(`/orders/${order.id}`)).json()) as { status: string }).status;
        await expect.poll(status).toBe('confirmed');
      } finally {
        await catalogAdmin.delete(`/webhooks/${id}`);
        await wiremock!.remove(stub);
      }
    });
  },
);
