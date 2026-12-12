import { describe, expect, it } from 'vitest';
import { openApiDocument } from '../../../../apps/order-service/src/api';
import { asyncApiDocument } from '../../../../apps/order-service/src/asyncapi';
import { checkHttpPact, checkMessagePact, relaxed, type PactFile } from '../../src/bidirectional';

// The bi-directional checks must fail for each kind of mismatch, or a green run means nothing.
// These pacts are written by hand in the V4 shape Pact writes, against the real documents.

const ORDER_ID = '7d1c5a8e-3f2b-4c6d-9e8a-1b2c3d4e5f60';
const auth = {
  issuer: 'http://localhost:8180/realms/aiqa',
  audience: 'order-service',
  jwksUrl: 'http://x/certs',
};
const openApi = openApiDocument({ auth });

const httpPact = (...interactions: Record<string, unknown>[]): PactFile => ({
  consumer: { name: 'storefront' },
  provider: { name: 'order-service' },
  interactions: interactions.map((i, n) => ({
    type: 'Synchronous/HTTP',
    description: `interaction ${n}`,
    ...i,
  })),
});
const json = (content: unknown) => ({ content, contentType: 'application/json' });
const readOrder = (path: string, status: number, content?: unknown) => ({
  request: { method: 'GET', path },
  response: { status, ...(content === undefined ? {} : { body: json(content) }) },
});
const order = {
  id: ORDER_ID,
  customerId: 'c0ffee00-1234-4abc-8def-0123456789ab',
  currency: 'USD',
  totalCents: 2500,
  lines: [{ sku: 'SKU-1', quantity: 2, unitPriceCents: 1250 }],
};

describe('checkHttpPact', () => {
  it('accepts a consumer that reads fewer fields than the provider documents', () => {
    expect(
      checkHttpPact(
        httpPact(readOrder(`/orders/${ORDER_ID}`, 200, { id: ORDER_ID, status: 'confirmed' })),
        openApi,
      ),
    ).toEqual([]);
  });

  it('refuses a field the provider never promised', () => {
    const problems = checkHttpPact(
      httpPact(readOrder(`/orders/${ORDER_ID}`, 200, { id: ORDER_ID, discountCents: 100 })),
      openApi,
    );
    expect(problems.join('\n')).toContain('discountCents');
  });

  it('refuses a value the schema does not allow, and a status the operation does not document', () => {
    expect(
      checkHttpPact(httpPact(readOrder(`/orders/${ORDER_ID}`, 200, { status: 'shipped' })), openApi).join(),
    ).toContain('allowed values');
    expect(checkHttpPact(httpPact(readOrder(`/orders/${ORDER_ID}`, 410)), openApi).join()).toContain(
      'status 410 is not documented',
    );
  });

  it('refuses a path or a method the document does not have, and a path parameter its schema refuses', () => {
    expect(checkHttpPact(httpPact(readOrder('/carts/1', 200)), openApi).join()).toContain('no path');
    const remove = { request: { method: 'DELETE', path: `/orders/${ORDER_ID}` }, response: { status: 204 } };
    expect(checkHttpPact(httpPact(remove), openApi).join()).toContain('no DELETE operation');
    expect(checkHttpPact(httpPact(readOrder('/orders/42', 404)), openApi).join()).toContain(
      'path parameter id',
    );
  });

  it('holds a request it expects to succeed to the full request schema, but not one it expects refused', () => {
    const withoutCustomer: Record<string, unknown> = { ...order };
    delete withoutCustomer.customerId;
    const place = (status: number) => ({
      request: { method: 'POST', path: '/orders', body: json(withoutCustomer) },
      response: { status },
    });
    expect(checkHttpPact(httpPact(place(202)), openApi).join()).toContain(
      "must have required property 'customerId'",
    );
    expect(checkHttpPact(httpPact(place(400)), openApi)).toEqual([]);
  });

  it('notices a protected operation called without a token', () => {
    const save = (headers: Record<string, string[]>) => ({
      request: {
        method: 'PUT',
        path: '/products/SKU-1',
        headers,
        body: json({ name: 'Mug', priceCents: 1250, stock: 3 }),
      },
      response: { status: 200 },
    });
    expect(checkHttpPact(httpPact(save({})), openApi).join()).toContain('needs a token');
    expect(checkHttpPact(httpPact(save({ authorization: ['Bearer t'] })), openApi)).toEqual([]);
  });

  it('matches a literal path before a parameterised one', () => {
    expect(
      checkHttpPact(
        httpPact({
          request: { method: 'GET', path: '/livez' },
          response: { status: 200, body: json({ live: true }) },
        }),
        openApi,
      ),
    ).toEqual([]);
  });
});

describe('checkMessagePact', () => {
  const messagePact = (topic: unknown, content: unknown): PactFile => ({
    consumer: { name: 'notifications' },
    provider: { name: 'order-service' },
    interactions: [
      {
        type: 'Asynchronous/Messages',
        description: 'an event',
        contents: json(content),
        metadata: { topic },
      },
    ],
  });
  const asyncApi = asyncApiDocument();

  it('accepts an event the service sends, with fewer fields than documented', () => {
    expect(checkMessagePact(messagePact('orders.confirmed', { orderId: ORDER_ID }), asyncApi)).toEqual([]);
  });

  it('refuses an unknown topic, a missing topic, and a field the event does not have', () => {
    expect(checkMessagePact(messagePact('orders.shipped', {}), asyncApi).join()).toContain('no channel');
    expect(checkMessagePact(messagePact(undefined, {}), asyncApi).join()).toContain('names no topic');
    expect(
      checkMessagePact(messagePact('orders.rejected', { orderId: ORDER_ID, code: 7 }), asyncApi).join(),
    ).toContain('code');
  });
});

describe('relaxed', () => {
  it('drops required everywhere and closes every object to undocumented fields', () => {
    const schema = {
      type: 'object',
      required: ['a'],
      properties: { a: { type: 'object', required: ['b'], properties: { b: { type: 'string' } } } },
    };
    expect(relaxed(schema)).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: {
        a: { type: 'object', additionalProperties: false, properties: { b: { type: 'string' } } },
      },
    });
  });
});
