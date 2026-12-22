// Unit tests for the GraphQL API: depth and cost limits, field authorisation, persisted queries,
// mutations and subscriptions.
import { createHash } from 'node:crypto';
import { parse } from 'graphql';
import { describe, expect, it } from 'vitest';
import type { AuthResult } from '../src/auth';
import {
  createGraphQl,
  MAX_COST,
  MAX_DEPTH,
  measure,
  type GraphQlDeps,
  type OrderData,
  type ProductData,
} from '../src/graphql';

const lamp: ProductData = { sku: 'LAMP-1', name: 'Lamp', priceCents: 1200, stock: 7 };
const order: OrderData = {
  id: '00000000-0000-4000-8000-000000000001',
  customerId: '00000000-0000-4000-8000-000000000002',
  status: 'confirmed',
  totalCents: 2400,
  currency: 'USD',
  rejectionReason: null,
  lines: [{ sku: 'LAMP-1', quantity: 2, unitPriceCents: 1200 }],
};

/** Fake data, and an authorizer that knows two tokens: "admin" (catalog-admin) and "viewer" (no role). */
function api(overrides: Partial<GraphQlDeps> = {}) {
  const placed: unknown[] = [];
  const authorize = async (authorization: string | undefined, role: string): Promise<AuthResult> => {
    if (!authorization)
      return { ok: false, status: 401, error: undefined, description: 'a bearer token is required' };
    if (authorization === 'Bearer admin' && role === 'catalog-admin') return { ok: true } as AuthResult;
    return {
      ok: false,
      status: 403,
      error: 'insufficient_scope',
      description: `the token lacks the ${role} role`,
    };
  };
  const deps: GraphQlDeps = {
    readProduct: async (sku) => (sku === lamp.sku ? lamp : undefined),
    listProducts: async (limit) => [lamp].slice(0, limit),
    setStock: async (sku, stock) => (sku === lamp.sku ? { ...lamp, stock } : undefined),
    readOrder: async (id) => (id === order.id ? order : undefined),
    placeOrder: async (input) => {
      placed.push(input);
      return { orderId: (input as { id: string }).id, status: 'accepted' };
    },
    authorize,
    pollMs: 1,
    ...overrides,
  };
  return { gql: createGraphQl(deps), placed };
}

describe('GraphQL: depth and cost', () => {
  it('counts depth through fragments, and cost with list pages', () => {
    expect(measure(parse('{ product(sku: "A") { sku name } }'))).toEqual({ depth: 2, cost: 3 });
    expect(measure(parse('{ products(first: 10) { sku } }'))).toEqual({ depth: 2, cost: 20 });
    expect(measure(parse('query ($n: Int) { products(first: $n) { sku } }'), { n: 5 })).toEqual({
      depth: 2,
      cost: 10,
    });
    expect(
      measure(parse('fragment F on Order { lines { product { sku } } } { order(id: "x") { ...F } }')),
    ).toEqual({
      depth: 4,
      cost: 4,
    });
    expect(measure(parse('{ __typename product(sku: "A") { __typename } }'))).toEqual({ depth: 2, cost: 1 });
  });

  it(`refuses a query deeper than ${MAX_DEPTH}, before running it, introspection included`, async () => {
    const { gql } = api();
    // This schema is at most four levels deep (order, lines, product, sku); introspection goes further.
    expect(
      (await gql.http({ query: `{ order(id: "${order.id}") { lines { product { sku } } } }` })).status,
    ).toBe(200);
    expect((await gql.http({ query: '{ __schema { types { name } } }' })).status).toBe(200);
    const deep = '{ __schema { types { fields { type { ofType { ofType { name } } } } } } }';
    const answer = await gql.http({ query: deep });
    expect(answer.status).toBe(400);
    expect(answer.body.errors?.[0]).toMatchObject({
      message: `the query is 7 levels deep; at most ${MAX_DEPTH} are allowed`,
      extensions: { code: 'DEPTH_LIMIT', depth: 7, limit: MAX_DEPTH },
    });
  });

  it(`refuses a query that would cost more than ${MAX_COST}`, async () => {
    const { gql } = api();
    const fields = Array.from(
      { length: 12 },
      (_, i) => `p${i}: products(first: 100) { sku name priceCents }`,
    ).join(' ');
    const answer = await gql.http({ query: `{ ${fields} }` });
    expect(answer.status).toBe(400);
    expect(answer.body.errors?.[0]).toMatchObject({
      message: `the query would cost 4800; at most ${MAX_COST} is allowed`,
      extensions: { code: 'COST_LIMIT', cost: 4800, limit: MAX_COST },
    });
  });

  it('refuses a page over 100, and a query that does not parse', async () => {
    const { gql } = api();
    const page = await gql.http({ query: '{ products(first: 101) { sku } }' });
    expect(page.body.errors?.[0]).toMatchObject({
      message: 'first must be between 1 and 100',
      extensions: { code: 'BAD_USER_INPUT' },
    });
    const broken = await gql.http({ query: '{ products(' });
    expect(broken.status).toBe(400);
    expect(broken.body.errors?.[0]?.message).toMatch(/^Syntax Error/);
  });
});

describe('GraphQL: field-level authorisation', () => {
  it('shows stock only to catalog-admin; others get the rest, with FORBIDDEN or UNAUTHENTICATED at the field', async () => {
    const { gql } = api();
    const query = '{ product(sku: "LAMP-1") { sku name stock } }';
    expect((await gql.http({ query }, 'Bearer admin')).body).toEqual({
      data: { product: { sku: 'LAMP-1', name: 'Lamp', stock: 7 } },
    });

    const viewer = await gql.http({ query }, 'Bearer viewer');
    expect(viewer.body.data).toEqual({ product: { sku: 'LAMP-1', name: 'Lamp', stock: null } });
    expect(viewer.body.errors).toEqual([
      expect.objectContaining({
        message: 'this needs the catalog-admin role',
        path: ['product', 'stock'],
        extensions: { code: 'FORBIDDEN' },
      }),
    ]);

    const anonymous = await gql.http({ query });
    expect(anonymous.body.errors?.[0]).toMatchObject({
      message: 'a bearer token is required',
      extensions: { code: 'UNAUTHENTICATED' },
    });
  });

  it('lets only catalog-admin set stock, and says when the product does not exist', async () => {
    const { gql } = api();
    const set = (sku: string, token?: string) =>
      gql.http({ query: `mutation { setStock(sku: "${sku}", stock: 3) { sku stock } }` }, token);
    expect((await set('LAMP-1', 'Bearer admin')).body).toEqual({
      data: { setStock: { sku: 'LAMP-1', stock: 3 } },
    });
    expect((await set('LAMP-1', 'Bearer viewer')).body).toMatchObject({
      data: null,
      errors: [{ extensions: { code: 'FORBIDDEN' } }],
    });
    expect((await set('NOPE', 'Bearer admin')).body.errors?.[0]).toMatchObject({
      message: 'no product NOPE',
      extensions: { code: 'NOT_FOUND' },
    });
  });
});

describe('GraphQL: persisted queries', () => {
  const query = '{ product(sku: "LAMP-1") { name } }';
  const hash = createHash('sha256').update(query).digest('hex');

  it('asks for the query the first time, then runs it by hash alone', async () => {
    const { gql } = api();
    const unknown = await gql.http({ extensions: { persistedQuery: { version: 1, sha256Hash: hash } } });
    expect(unknown).toEqual({
      status: 200,
      body: {
        errors: [{ message: 'PersistedQueryNotFound', extensions: { code: 'PERSISTED_QUERY_NOT_FOUND' } }],
      },
    });
    expect(
      (await gql.http({ query, extensions: { persistedQuery: { version: 1, sha256Hash: hash } } })).body,
    ).toEqual({
      data: { product: { name: 'Lamp' } },
    });
    expect(
      (await gql.http({ extensions: { persistedQuery: { version: 1, sha256Hash: hash } } })).body,
    ).toEqual({
      data: { product: { name: 'Lamp' } },
    });
  });

  it('refuses a query whose hash is not its own', async () => {
    const { gql } = api();
    const answer = await gql.http({
      query: '{ products { sku } }',
      extensions: { persistedQuery: { version: 1, sha256Hash: hash } },
    });
    expect(answer).toEqual({
      status: 400,
      body: {
        errors: [
          {
            message: 'the query does not match its SHA-256 hash',
            extensions: { code: 'PERSISTED_QUERY_HASH_MISMATCH' },
          },
        ],
      },
    });
  });
});

describe('GraphQL: mutations and subscriptions', () => {
  it('places an order through the service’s own path', async () => {
    const { gql, placed } = api();
    const answer = await gql.http({
      query: 'mutation ($input: PlaceOrderInput!) { placeOrder(input: $input) { orderId status } }',
      variables: {
        input: { id: order.id, customerId: order.customerId, currency: 'USD', lines: order.lines },
      },
    });
    expect(answer.body).toEqual({ data: { placeOrder: { orderId: order.id, status: 'accepted' } } });
    expect(placed).toEqual([
      { id: order.id, customerId: order.customerId, currency: 'USD', lines: order.lines },
    ]);
  });

  it('refuses a subscription over HTTP: it is served over WebSocket', async () => {
    const { gql } = api();
    const answer = await gql.http({ query: `subscription { orderStatus(id: "${order.id}") { status } }` });
    expect(answer.status).toBe(400);
    expect(answer.body.errors?.[0]?.message).toBe('subscriptions are served over WebSocket at /graphql');
  });

  it('streams PENDING then the decision, and ends', async () => {
    let calls = 0;
    const { gql } = api({ readOrder: async () => (++calls < 3 ? undefined : order) });
    const prepared = gql.prepare(`subscription { orderStatus(id: "${order.id}") { orderId status } }`, {});
    const stream = (await gql.subscribe({
      schema: gql.schema,
      document: prepared.document!,
      contextValue: gql.context(),
    })) as AsyncIterable<{ data: unknown }>;
    const events: unknown[] = [];
    for await (const event of stream) events.push(event.data);
    expect(events).toEqual([
      { orderStatus: { orderId: order.id, status: 'PENDING' } },
      { orderStatus: { orderId: order.id, status: 'CONFIRMED' } },
    ]);
  });
});
