import { anOrder, type Order } from '@aiqa/test-data-engine';
import type { APIRequestContext } from '@playwright/test';
import { expect, freshProducts, test } from '../../src/fixtures';

// More of what a client relies on (beside http-behaviour.spec.ts): filtering and sorting a list,
// optimistic locking with ETag and If-Match, a multipart CSV upload, and the 202 pattern done fully
// (Location to a status resource, Retry-After, 303 once decided). The service's side is
// apps/order-service/src/http-behaviour.ts and main.ts.

const body = ({ id, customerId, currency, totalCents, lines }: Order) => ({
  id,
  customerId,
  currency,
  totalCents,
  lines,
});

async function placeAndWait(service: APIRequestContext, order: Order) {
  expect((await service.post('/orders', { data: body(order) })).status()).toBe(202);
  await expect.poll(async () => (await service.get(`/orders/${order.id}`)).status()).toBe(200);
}

const nextUrl = (link: string | undefined) => /<([^>]+)>;\s*rel="next"/.exec(link ?? '')?.[1];
const idsOf = async (page: { json(): Promise<unknown> }) =>
  ((await page.json()) as { orders: { id: string }[] }).orders.map((o) => o.id);

test.describe('Order service HTTP features', { tag: ['@http', '@regression', '@team-orders'] }, () => {
  test.afterEach(async ({ db, seed }) => {
    // Products this test wrote through the API (stockProducts cleans up its own).
    await db.query('DELETE FROM products WHERE sku = ANY($1)', [
      freshProducts(seed + 500, 4).map((p) => p.sku),
    ]);
  });

  test("a customer's orders filter by status and sort either way, and paging keeps the filter", async ({
    service,
    seed,
    stockProducts,
  }) => {
    const [inStock] = await stockProducts(freshProducts(seed, 1, { stock: 100 }));
    const [soldOut] = await stockProducts(freshProducts(seed + 1, 1, { stock: 0 }));
    const customer = { id: crypto.randomUUID() };
    // Placed one after another, so they are stored in this order: confirmed, rejected, confirmed, rejected.
    const orders = [inStock!, soldOut!, inStock!, soldOut!].map((product, i) =>
      anOrder(seed + 10 + i)
        .from([product])
        .forCustomer(customer)
        .build(),
    );
    for (const order of orders) await placeAndWait(service, order);
    const ids = orders.map((o) => o.id);
    const base = `/customers/${customer.id}/orders`;

    expect(await idsOf(await service.get(base))).toEqual([...ids].reverse());
    expect(await idsOf(await service.get(`${base}?sort=createdAt`))).toEqual(ids);
    expect(await idsOf(await service.get(`${base}?status=rejected`))).toEqual([ids[3], ids[1]]);

    // One order a page, oldest first, confirmed only: the Link carries the filter and the sort.
    const seen: string[] = [];
    const links: string[] = [];
    let url: string | undefined = `${base}?limit=1&status=confirmed&sort=createdAt`;
    while (url) {
      const page = await service.get(url);
      expect(page.status()).toBe(200);
      seen.push(...(await idsOf(page)));
      url = nextUrl(page.headers()['link']);
      links.push(...(url ? [url] : []));
    }
    expect(seen).toEqual([ids[0], ids[2]]);
    expect(links).toHaveLength(1);
    expect(links[0]).toContain('status=confirmed');
    expect(links[0]).toContain('sort=createdAt');
  });

  test('orders stored in the same millisecond are each paged exactly once, either way', async ({
    db,
    service,
  }) => {
    // Three orders microseconds apart, written straight into the table: a cursor cut to milliseconds
    // skipped two of them newest first, and repeated the last forever oldest first.
    const customer = crypto.randomUUID();
    const ids = [1, 2, 3].map(() => crypto.randomUUID());
    await db.query(
      `INSERT INTO orders (id, customer_id, status, total_cents, currency, created_at)
       SELECT unnest($1::uuid[]), $2, 'confirmed', 100, 'USD',
              unnest(ARRAY['2026-12-13T10:00:00.775100Z', '2026-12-13T10:00:00.775200Z',
                           '2026-12-13T10:00:00.775300Z']::timestamptz[])`,
      [ids, customer],
    );
    try {
      for (const sort of ['-createdAt', 'createdAt']) {
        const seen: string[] = [];
        let url: string | undefined = `/customers/${customer}/orders?limit=1&sort=${sort}`;
        for (let page = 0; url && page < 10; page++) {
          const answer = await service.get(url);
          seen.push(...(await idsOf(answer)));
          url = nextUrl(answer.headers()['link']);
        }
        expect(seen, sort).toEqual(sort === 'createdAt' ? ids : [...ids].reverse());
      }
    } finally {
      await db.query('DELETE FROM orders WHERE id = ANY($1)', [ids]);
    }
  });

  test('a list query is refused by name when it is wrong, not quietly ignored', async ({ service }) => {
    const base = `/customers/${crypto.randomUUID()}/orders`;
    for (const [query, message] of [
      ['stauts=confirmed', 'unknown query parameter: stauts'],
      ['status=pending', 'status must be confirmed or rejected'],
      ['sort=price', 'sort must be createdAt (oldest first) or -createdAt (newest first)'],
    ] as const) {
      const answer = await service.get(`${base}?${query}`);
      expect(answer.status(), query).toBe(400);
      expect((await answer.json()).error, query).toBe(message);
    }
  });

  test('a cursor from one sort order is refused for the other, so no order is skipped or repeated', async ({
    service,
    seed,
    stockProducts,
  }) => {
    const products = await stockProducts(freshProducts(seed, 1, { stock: 100 }));
    const customer = { id: crypto.randomUUID() };
    for (const i of [0, 1])
      await placeAndWait(
        service,
        anOrder(seed + 20 + i)
          .from(products)
          .forCustomer(customer)
          .build(),
      );
    const first = await service.get(`/customers/${customer.id}/orders?limit=1`);
    const next = new URL(nextUrl(first.headers()['link'])!, 'http://x').searchParams.get('after')!;
    const crossed = await service.get(
      `/customers/${customer.id}/orders?limit=1&sort=createdAt&after=${next}`,
    );
    expect(crossed.status()).toBe(400);
    expect((await crossed.json()).error).toBe('after is a cursor for the other sort order');
  });

  test('If-Match replaces only the version that was read; a stale ETag gets 412 and changes nothing', async ({
    catalogAdmin,
    service,
    seed,
  }) => {
    const [p] = freshProducts(seed + 500, 1);
    const path = `/products/${p!.sku}`;
    const created = await catalogAdmin.put(path, {
      data: { name: p!.name, priceCents: 1000, stock: 5 },
      headers: { 'if-none-match': '*' },
    });
    expect(created.status()).toBe(201);
    const v1 = created.headers()['etag']!;
    expect((await service.get(path)).headers()['etag'], 'GET shows the ETag the write returned').toBe(v1);

    const updated = await catalogAdmin.put(path, {
      data: { name: p!.name, priceCents: 1100, stock: 5 },
      headers: { 'if-match': v1 },
    });
    expect(updated.status()).toBe(200);
    expect(updated.headers()['etag']).not.toBe(v1);

    // A second client still holding v1 would overwrite the price change it never saw: refused.
    const stale = await catalogAdmin.put(path, {
      data: { name: p!.name, priceCents: 900, stock: 5 },
      headers: { 'if-match': v1 },
    });
    expect(stale.status()).toBe(412);
    expect((await stale.json()).error).toBe('the product changed since that ETag was read (If-Match)');
    expect((await (await service.get(path)).json()).priceCents).toBe(1100);

    const again = await catalogAdmin.put(path, {
      data: { name: p!.name, priceCents: 1, stock: 1 },
      headers: { 'if-none-match': '*' },
    });
    expect(again.status(), 'If-None-Match: * only creates').toBe(412);
  });

  test('two writers with the same ETag at the same moment: exactly one wins', async ({
    catalogAdmin,
    seed,
  }) => {
    const [p] = freshProducts(seed + 501, 1);
    const path = `/products/${p!.sku}`;
    const v1 = (
      await catalogAdmin.put(path, { data: { name: p!.name, priceCents: 1000, stock: 5 } })
    ).headers()['etag']!;
    const answers = await Promise.all(
      [2000, 3000].map((priceCents) =>
        catalogAdmin.put(path, {
          data: { name: p!.name, priceCents, stock: 5 },
          headers: { 'if-match': v1 },
        }),
      ),
    );
    expect(answers.map((a) => a.status()).sort()).toEqual([200, 412]);
  });

  test('a CSV of products is uploaded as multipart: good lines written, bad ones refused by line', async ({
    catalogAdmin,
    db,
    seed,
  }) => {
    const [a, b, c] = freshProducts(seed + 502, 3);
    const csv = [
      'sku,name,priceCents,stock',
      `${a!.sku},"${a!.name}, imported",1500,10`,
      `${b!.sku},${b!.name},0,10`,
      `${c!.sku},${c!.name},2500,3`,
    ].join('\n');
    const answer = await catalogAdmin.post('/products/import', {
      multipart: { file: { name: 'products.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) } },
    });
    expect(answer.status()).toBe(200);
    const result = (await answer.json()) as { created: number; updated: number; refused: { line: number }[] };
    expect(result).toMatchObject({ created: 2, updated: 0 });
    expect(result.refused.map((r) => r.line)).toEqual([3]);
    const { rows } = await db.query<{ sku: string; name: string }>(
      'SELECT sku, name FROM products WHERE sku = ANY($1) ORDER BY sku',
      [[a!.sku, b!.sku, c!.sku]],
    );
    expect(rows.map((r) => r.sku).sort()).toEqual([a!.sku, c!.sku].sort());
    expect(rows.find((r) => r.sku === a!.sku)?.name).toBe(`${a!.name}, imported`);
    await db.query('DELETE FROM products WHERE sku = ANY($1)', [[a!.sku, c!.sku]]);
  });

  test('an upload that is not multipart gets 415, and one over 1 MB gets 413', async ({ catalogAdmin }) => {
    const notMultipart = await catalogAdmin.post('/products/import', { data: { file: 'sku,name' } });
    expect(notMultipart.status()).toBe(415);
    const huge = await catalogAdmin.post('/products/import', {
      multipart: {
        file: { name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.alloc(1024 * 1024 + 1, 'a') },
      },
    });
    expect(huge.status()).toBe(413);
  });

  test('a 202 says where to ask and how soon; the status answers pending, then 303 to the order', async ({
    service,
    seed,
    stockProducts,
  }) => {
    const order = anOrder(seed)
      .from(await stockProducts(freshProducts(seed, 1, { stock: 10 })))
      .build();
    const accepted = await service.post('/orders', { data: body(order) });
    expect(accepted.status()).toBe(202);
    const location = accepted.headers()['location'];
    expect(location).toBe(`/orders/${order.id}/status`);
    expect(Number(accepted.headers()['retry-after'])).toBeGreaterThan(0);

    // Without following the redirect, the status is pending (with Retry-After) until it is a 303.
    const pendingAnswers: { body: unknown; retryAfter?: string }[] = [];
    await expect
      .poll(async () => {
        const status = await service.get(location!, { maxRedirects: 0 });
        if (status.status() === 200)
          pendingAnswers.push({ body: await status.json(), retryAfter: status.headers()['retry-after'] });
        return status.status() === 303 ? status.headers()['location'] : `${status.status()}`;
      })
      .toBe(`/orders/${order.id}`);
    // The order may be decided before the first poll; every answer before that said pending.
    for (const answer of pendingAnswers)
      expect(answer).toEqual({ body: { orderId: order.id, status: 'pending' }, retryAfter: '1' });

    // Followed, the same request ends at the decided order.
    const decided = await service.get(location!);
    expect(decided.url()).toMatch(new RegExp(`/orders/${order.id}$`));
    expect((await decided.json()).status).toBe('confirmed');
  });

  test('the status of an order nobody placed is 404', async ({ service }) => {
    expect((await service.get(`/orders/${crypto.randomUUID()}/status`)).status()).toBe(404);
  });
});
