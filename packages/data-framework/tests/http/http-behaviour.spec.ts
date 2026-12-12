import { anOrder, type Order } from '@aiqa/test-data-engine';
import type { APIRequestContext } from '@playwright/test';
import { expect, freshProducts, test } from '../../src/fixtures';

// What a client relies on beyond the status code: conditional requests (ETag and 304), paging by the
// Link header, a quota per client (429 with Retry-After), and Server-Sent Events. The service's side
// is apps/order-service/src/http-behaviour.ts.

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

/** Places the order over HTTP and waits until GET /orders/{id} has it, decided. */
async function placeAndWait(service: APIRequestContext, order: Order) {
  expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
  await expect.poll(async () => (await service.get(`/orders/${order.id}`)).status()).toBe(200);
}

/** The URL of rel="next" in a Link header, or undefined on the last page. */
const nextUrl = (link: string | undefined) => /<([^>]+)>;\s*rel="next"/.exec(link ?? '')?.[1];

/** Server-Sent Events in a finished stream, as { event, data } in order. */
const parseEvents = (text: string) =>
  text
    .split('\n\n')
    .filter((block) => block.trim() !== '')
    .map((block) => {
      const lines = block.split('\n');
      const field = (name: string) =>
        lines
          .filter((line) => line.startsWith(`${name}: `))
          .map((line) => line.slice(name.length + 2))
          .join('\n');
      return { event: field('event'), data: JSON.parse(field('data')) as Record<string, unknown> };
    });

test.describe('Order service HTTP behaviour', { tag: ['@http', '@regression', '@team-orders'] }, () => {
  test('GET /orders/{id} answers 304 to its own ETag, and the full order to a stale one', async ({
    service,
    seed,
    stockProducts,
  }) => {
    const order = anOrder(seed)
      .from(await stockProducts(freshProducts(seed, 1, { stock: 10 })))
      .build();
    await placeAndWait(service, order);

    const first = await service.get(`/orders/${order.id}`);
    const etag = first.headers()['etag'];
    expect(etag).toMatch(/^"[A-Za-z0-9_-]+"$/);
    // The client may keep the copy, but must ask again each time: an order's status changes.
    expect(first.headers()['cache-control']).toBe('no-cache');

    const unchanged = await service.get(`/orders/${order.id}`, { headers: { 'if-none-match': etag! } });
    expect(unchanged.status()).toBe(304);
    expect(unchanged.headers()['etag']).toBe(etag);
    expect(await unchanged.body()).toHaveLength(0);

    const stale = await service.get(`/orders/${order.id}`, { headers: { 'if-none-match': '"stale"' } });
    expect(stale.status()).toBe(200);
    expect((await stale.json()).id).toBe(order.id);
  });

  test("a customer's orders are paged by following the Link header until there is no next", async ({
    service,
    seed,
    stockProducts,
  }) => {
    const products = await stockProducts(freshProducts(seed, 2, { stock: 100 }));
    const customer = { id: crypto.randomUUID() };
    const orders = [0, 1, 2].map((i) =>
      anOrder(seed + i)
        .from(products)
        .forCustomer(customer)
        .build(),
    );
    for (const order of orders) await placeAndWait(service, order);

    const seen: string[] = [];
    let url: string | undefined = `/customers/${customer.id}/orders?limit=2`;
    let pages = 0;
    while (url) {
      const page = await service.get(url);
      expect(page.status()).toBe(200);
      seen.push(...((await page.json()) as { orders: { id: string }[] }).orders.map((o) => o.id));
      url = nextUrl(page.headers()['link']);
      pages += 1;
    }

    expect(pages).toBe(2);
    expect(seen.sort()).toEqual(orders.map((o) => o.id).sort());
  });

  test('a named client gets its quota, then 429 with Retry-After; anonymous callers are not counted', async ({
    service,
  }) => {
    const client = { 'x-client-id': `spec-${crypto.randomUUID().slice(0, 8)}` };
    const first = await service.get('/openapi.json', { headers: client });
    const limit = Number(first.headers()['ratelimit-limit']);
    expect(limit).toBeGreaterThan(0);
    expect(Number(first.headers()['ratelimit-remaining'])).toBe(limit - 1);

    for (let i = 1; i < limit; i++)
      expect((await service.get('/openapi.json', { headers: client })).status()).toBe(200);

    const refused = await service.get('/openapi.json', {
      headers: { ...client, accept: 'application/problem+json' },
    });
    expect(refused.status()).toBe(429);
    expect(refused.headers()['ratelimit-remaining']).toBe('0');
    const retryAfter = Number(refused.headers()['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(Number(refused.headers()['ratelimit-reset']));
    expect(await refused.json()).toMatchObject({ status: 429, title: 'Too Many Requests' });

    const anonymous = await service.get('/openapi.json');
    expect(anonymous.status()).toBe(200);
    expect(anonymous.headers()['ratelimit-limit']).toBeUndefined();
  });

  test('GET /orders/{id}/events streams the status as Server-Sent Events, and ends once decided', async ({
    service,
    seed,
    stockProducts,
  }) => {
    const order = anOrder(seed)
      .from(await stockProducts(freshProducts(seed, 1, { stock: 10 })))
      .build();
    // Open the stream first, so it can see the order before it is decided.
    const stream = service.get(`/orders/${order.id}/events`, { headers: { accept: 'text/event-stream' } });
    expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
    const response = await stream;

    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('text/event-stream');
    expect(response.headers()['cache-control']).toBe('no-cache');
    const events = parseEvents(await response.text());
    expect(events.every((e) => e.event === 'status' && e.data.orderId === order.id)).toBe(true);
    const statuses = events.map((e) => e.data.status);
    // Each change once, in order: maybe pending, then the decision, then the stream ends.
    expect(statuses.at(-1)).toBe('confirmed');
    expect(['pending', 'confirmed']).toEqual(expect.arrayContaining(statuses));
    expect(new Set(statuses).size).toBe(statuses.length);
  });
});
