import { anOrder } from '@aiqa/test-data-engine';
import { stack } from '../../src/stack';
import { expect, freshProducts, test } from '../../src/fixtures';

// WebSocket GET /orders/{id}/updates: "pending" first, then the decision, then the service closes the
// socket with 1000. The load profile `ws` drives the same stream at 10 orders a second.

type Update = { orderId: string; status: string; rejectionReason: string | null };

/** Opens the stream; `opened` resolves once the socket is open, `done` when the service closes it. */
function follow(id: string) {
  const ws = new WebSocket(`${stack.serviceUrl.replace(/^http/, 'ws')}/orders/${id}/updates`);
  const updates: Update[] = [];
  ws.onmessage = (e) => updates.push(JSON.parse(String(e.data)) as Update);
  const opened = new Promise<void>((resolve) => ws.addEventListener('open', () => resolve()));
  const done = new Promise<{ updates: Update[]; code: number }>((resolve, reject) => {
    ws.onclose = (e) => resolve({ updates, code: e.code });
    ws.onerror = () => reject(new Error('websocket error'));
  });
  return { opened, done };
}

test.describe('Order updates over WebSocket', () => {
  test('pending, then confirmed, then closed by the service', async ({ service, seed, stockProducts }) => {
    const products = await stockProducts(freshProducts(seed, 1, { stock: 5 }));
    const order = anOrder(seed).from(products).build();
    const stream = follow(order.id);
    await stream.opened; // the order does not exist yet: the first update must be "pending"
    expect((await service.post('/orders', { data: order })).status()).toBe(202);

    const { updates, code } = await stream.done;
    expect(code).toBe(1000);
    expect(updates.at(-1)).toEqual({ orderId: order.id, status: 'confirmed', rejectionReason: null });
    expect(updates[0]!.status).toBe('pending');
  });

  test('an order that is already decided is reported at once', async ({ service, seed, stockProducts }) => {
    const products = await stockProducts(freshProducts(seed, 1, { stock: 5 }));
    const order = anOrder(seed).from(products).build();
    expect((await service.post('/orders', { data: order })).status()).toBe(202);
    await expect
      .poll(async () => (await service.get(`/orders/${order.id}`)).status(), { timeout: 15_000 })
      .toBe(200);

    const { updates, code } = await follow(order.id).done;
    expect(code).toBe(1000);
    expect(updates.map((u) => u.status)).toEqual(['confirmed']);
  });

  test('a stream for something that is not an order id is closed with 4404', async () => {
    expect((await follow('not-an-order').done).code).toBe(4404);
  });
});
