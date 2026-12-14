import { createHash } from 'node:crypto';
import { anOrder } from '@aiqa/test-data-engine';
import { createClient } from 'graphql-ws';
import { clientToken, CLIENTS } from '../../src/auth';
import { expect, freshProducts, test } from '../../src/fixtures';
import { stack } from '../../src/stack';

// The order service's own GraphQL API (apps/order-service/src/graphql.ts), against the running stack:
// a mutation that places an order and a subscription that follows it to its decision, the depth and
// cost limits, automatic persisted queries, and a field only catalog-admin may see. The public
// countries API (packages/api-framework) covers the client side of GraphQL; this is the server side.

type GraphQlBody = {
  data?: Record<string, unknown> | null;
  errors?: { message: string; path?: (string | number)[]; extensions?: Record<string, unknown> }[];
};

/** An order as the mutation takes it: its own fields only; the server works the total out from the lines. */
function inputOf(order: { id: string; customerId: string; currency: string; lines: unknown[] }) {
  return { id: order.id, customerId: order.customerId, currency: order.currency, lines: order.lines };
}

const PLACE = `mutation ($input: PlaceOrderInput!) { placeOrder(input: $input) { orderId status } }`;

test.describe('GraphQL: the order service', { tag: ['@graphql', '@regression', '@team-orders'] }, () => {
  const ask = async (
    service: import('@playwright/test').APIRequestContext,
    body: Record<string, unknown>,
    token?: string,
  ) => {
    const response = await service.post('/graphql', {
      data: body,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    return { status: response.status(), body: (await response.json()) as GraphQlBody };
  };

  test('an order placed by mutation is followed by subscription to its confirmation', async ({
    service,
    seed,
    stockProducts,
  }) => {
    const products = await stockProducts(freshProducts(seed, 1, { stock: 5 }));
    const order = anOrder(seed).from(products).build();
    const client = createClient({
      url: `${stack.serviceUrl.replace(/^http/, 'ws')}/graphql`,
      lazy: false,
      retryAttempts: 0,
    });
    try {
      const events: { status: string }[] = [];
      let listening!: () => void;
      const subscribed = new Promise<void>((resolve) => (listening = resolve));
      const finished = new Promise<void>((resolve, reject) =>
        client.subscribe<{ orderStatus: { status: string } }>(
          { query: `subscription { orderStatus(id: "${order.id}") { orderId status } }` },
          {
            next: (e) => {
              events.push(e.data!.orderStatus);
              listening();
            },
            error: reject,
            complete: resolve,
          },
        ),
      );
      // The order does not exist yet, so the first event is PENDING: once it is here, the
      // subscription is live and cannot miss the decision.
      await subscribed;
      const input = inputOf(order);
      const placed = await ask(service, { query: PLACE, variables: { input } });
      expect(placed).toEqual({
        status: 200,
        body: { data: { placeOrder: { orderId: order.id, status: 'accepted' } } },
      });
      await finished;
      expect(events.at(0)!.status).toBe('PENDING');
      expect(events.at(-1)).toEqual({ orderId: order.id, status: 'CONFIRMED' });
    } finally {
      await client.dispose();
    }

    const read = await ask(service, {
      query: `{ order(id: "${order.id}") { status totalCents lines { sku quantity } } }`,
    });
    expect(read.body.data).toEqual({
      order: {
        status: 'CONFIRMED',
        totalCents: order.totalCents,
        lines: order.lines.map(({ sku, quantity }) => ({ sku, quantity })),
      },
    });
  });

  test('an order that does not validate is refused by the mutation with BAD_USER_INPUT, and nothing is placed', async ({
    service,
    seed,
    stockProducts,
  }) => {
    const products = await stockProducts(freshProducts(seed, 1, { stock: 5 }));
    const input = inputOf(anOrder(seed).from(products).build());
    const answer = await ask(service, { query: PLACE, variables: { input: { ...input, currency: 'EUR' } } });
    expect(answer.status).toBe(200);
    expect(answer.body.data).toBeNull();
    expect(answer.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect((await service.get(`/orders/${input.id}`)).status()).toBe(404);
  });

  test('a query past the depth limit, or over the cost limit, is refused before it runs', async ({
    service,
  }) => {
    const deep = await ask(service, {
      query: '{ __schema { types { fields { type { ofType { ofType { name } } } } } } }',
    });
    expect(deep.status).toBe(400);
    expect(deep.body.errors?.[0]).toMatchObject({ extensions: { code: 'DEPTH_LIMIT', depth: 7, limit: 6 } });

    const fields = Array.from(
      { length: 12 },
      (_, i) => `p${i}: products(first: 100) { sku name priceCents }`,
    ).join(' ');
    const costly = await ask(service, { query: `{ ${fields} }` });
    expect(costly.status).toBe(400);
    expect(costly.body.errors?.[0]).toMatchObject({
      extensions: { code: 'COST_LIMIT', cost: 4800, limit: 1000 },
    });
  });

  test('a persisted query is asked for once, then runs by its hash; a hash that is not the query’s is refused', async ({
    service,
    seed,
    stockProducts,
  }) => {
    const [product] = await stockProducts(freshProducts(seed, 1, { stock: 2 }));
    const query = `{ product(sku: "${product!.sku}") { name priceCents } }`;
    const persistedQuery = { version: 1, sha256Hash: createHash('sha256').update(query).digest('hex') };

    expect((await ask(service, { extensions: { persistedQuery } })).body.errors?.[0]?.extensions?.code).toBe(
      'PERSISTED_QUERY_NOT_FOUND',
    );
    const first = await ask(service, { query, extensions: { persistedQuery } });
    const byHash = await ask(service, { extensions: { persistedQuery } });
    expect(byHash).toEqual(first);
    expect(byHash.body.data).toEqual({ product: { name: product!.name, priceCents: product!.priceCents } });

    const mismatch = await ask(service, { query: '{ products { sku } }', extensions: { persistedQuery } });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.errors?.[0]?.extensions?.code).toBe('PERSISTED_QUERY_HASH_MISMATCH');
  });

  test('stock is shown to catalog-admin only; other callers get the rest of the answer and FORBIDDEN at the field', async ({
    service,
    seed,
    stockProducts,
    authEnabled,
  }) => {
    test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
    const [product] = await stockProducts(freshProducts(seed, 1, { stock: 4 }));
    const query = `{ product(sku: "${product!.sku}") { sku stock } }`;

    const admin = await ask(service, { query }, await clientToken(CLIENTS.catalogAdmin));
    expect(admin.body).toEqual({ data: { product: { sku: product!.sku, stock: 4 } } });

    const storefront = await ask(service, { query }, await clientToken(CLIENTS.storefront));
    expect(storefront.body.data).toEqual({ product: { sku: product!.sku, stock: null } });
    expect(storefront.body.errors).toEqual([
      expect.objectContaining({ path: ['product', 'stock'], extensions: { code: 'FORBIDDEN' } }),
    ]);

    const anonymous = await ask(service, { query });
    expect(anonymous.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  test('the schema is published as SDL, so clients need not introspect deeply', async ({ service }) => {
    const response = await service.get('/graphql/schema');
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('type Subscription {');
  });
});
