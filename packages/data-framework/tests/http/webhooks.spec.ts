import { createHmac } from 'node:crypto';
import { anOrder, type Order } from '@aiqa/test-data-engine';
import { stack } from '../../src/stack';
import { expect, freshProducts, test, type WebhookDelivery } from '../../src/fixtures';

// Outgoing webhooks: the spec registers a receiver it runs itself, places an order, and checks the
// delivery the way a real receiver must: the Standard Webhooks signature over id.timestamp.body
// with the secret it was given, a timestamp close to now, and the event it asked for. The receiver
// listens in this process, so the service must be able to reach it: only inside the compose network.

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

/** The receiver's own check, written from the specification rather than shared with the service. */
function signatureIsValid(secret: string, delivery: WebhookDelivery): boolean {
  const id = String(delivery.headers['webhook-id']);
  const timestamp = String(delivery.headers['webhook-timestamp']);
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${delivery.body}`).digest('base64');
  // The header may carry several signatures, space-separated, while a secret is being rotated.
  return String(delivery.headers['webhook-signature']).split(' ').includes(`v1,${expected}`);
}

test.describe(
  'Order service webhooks',
  { tag: ['@http', '@security', '@regression', '@team-orders'] },
  () => {
    test.beforeEach(() => {
      test.skip(
        !stack.webhookHost,
        'AIQA_WEBHOOK_HOST is not set: the service has no name to call this run back on',
      );
    });

    test('a decided order is delivered, signed, to the registered URL', async ({
      catalogAdmin,
      service,
      webhookReceiver,
      seed,
      stockProducts,
    }) => {
      const registered = await catalogAdmin.post('/webhooks', {
        data: { url: webhookReceiver.url, events: ['order.confirmed'] },
      });
      expect(registered.status()).toBe(201);
      const webhook = (await registered.json()) as { id: string; secret: string };
      expect(registered.headers()['location']).toBe(`/webhooks/${webhook.id}`);
      expect(webhook.secret).toMatch(/^whsec_/);

      try {
        const order = anOrder(seed)
          .from(await stockProducts(freshProducts(seed, 1, { stock: 10 })))
          .build();
        expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);

        // Other specs place orders at the same time, so only this order's delivery counts.
        const mine = () =>
          webhookReceiver.deliveries.find(
            (d) => (JSON.parse(d.body) as { data?: { orderId?: string } }).data?.orderId === order.id,
          );
        await expect.poll(() => mine() !== undefined, { timeout: 20_000 }).toBe(true);
        const delivery = mine()!;

        expect(signatureIsValid(webhook.secret, delivery)).toBe(true);
        expect(signatureIsValid(`whsec_${Buffer.from('not the secret').toString('base64')}`, delivery)).toBe(
          false,
        );
        const sentAt = Number(delivery.headers['webhook-timestamp']);
        expect(Math.abs(Date.now() / 1000 - sentAt)).toBeLessThan(300);
        expect(delivery.headers['content-type']).toBe('application/json');
        expect(JSON.parse(delivery.body)).toMatchObject({
          type: 'order.confirmed',
          data: { orderId: order.id },
        });
      } finally {
        expect((await catalogAdmin.delete(`/webhooks/${webhook.id}`)).status()).toBe(204);
      }
      expect((await catalogAdmin.delete(`/webhooks/${webhook.id}`)).status()).toBe(404);
    });

    test('a URL on a host the service may not call is refused (no SSRF)', async ({ catalogAdmin }) => {
      for (const url of [
        'http://169.254.169.254/latest/meta-data',
        'http://postgres:5432/',
        'file:///etc/passwd',
      ]) {
        const response = await catalogAdmin.post('/webhooks', { data: { url } });
        expect(response.status(), url).toBe(400);
      }
    });

    test('registering a webhook needs the catalog-admin token', async ({
      service,
      webhookReceiver,
      authEnabled,
    }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth');
      const response = await service.post('/webhooks', { data: { url: webhookReceiver.url } });
      expect(response.status()).toBe(401);
    });
  },
);
