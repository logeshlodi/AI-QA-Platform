import { describe, expect, it } from 'vitest';
import { openApiDocument } from '../../../../apps/order-service/src/api';
import { breakingChanges, compareSchemas, type OpenApi } from '../../src/openapi-diff';

// Each rule both ways: the change that breaks a client is reported, the one that does not is not.

const object = (properties: Record<string, unknown>, required: string[] = [], closed = false) => ({
  type: 'object',
  properties,
  required,
  ...(closed ? { additionalProperties: false } : {}),
});
const str = { type: 'string' };

const operation = (op: Record<string, unknown>): OpenApi => ({ paths: { '/things': { post: op } } });
const withBody = (schema: unknown, response: unknown = str) =>
  operation({
    requestBody: { required: true, content: { 'application/json': { schema } } },
    responses: { '200': { content: { 'application/json': { schema: response } } } },
  });

describe('breakingChanges', () => {
  it('finds nothing between a document and itself', () => {
    const doc = openApiDocument({ auth: { issuer: 'http://i', audience: 'a', jwksUrl: 'http://j' } });
    expect(breakingChanges(doc, doc)).toEqual([]);
  });

  it('reports a removed path, a removed operation and a removed success status, but not a removed error', () => {
    const base = {
      paths: {
        '/a': { get: { responses: {} } },
        '/b': { get: { responses: { '200': {}, '404': {} } }, delete: { responses: {} } },
      },
    };
    const head = { paths: { '/b': { get: { responses: { '201': {} } } } } };
    expect(breakingChanges(base, head)).toEqual([
      '/a: removed',
      'GET /b 200: no longer returned',
      'DELETE /b: removed',
    ]);
  });

  it('reports a new required request field, not a new optional one', () => {
    const base = withBody(object({ a: str }, ['a']));
    expect(breakingChanges(base, withBody(object({ a: str, b: str }, ['a'])))).toEqual([]);
    expect(breakingChanges(base, withBody(object({ a: str, b: str }, ['a', 'b'])))).toEqual([
      'POST /things request body.b: now required',
    ]);
  });

  it('reports a request field removed only when unknown fields are refused', () => {
    const base = withBody(object({ a: str, b: str }));
    expect(breakingChanges(base, withBody(object({ a: str })))).toEqual([]);
    expect(breakingChanges(base, withBody(object({ a: str }, [], true)))).toEqual([
      'POST /things request body.b: removed, and unknown fields are refused',
    ]);
  });

  it('reports a response field removed or made optional, not one added', () => {
    const base = withBody(str, object({ a: str, b: str }, ['a', 'b']));
    expect(breakingChanges(base, withBody(str, object({ a: str, b: str, c: str }, ['a', 'b'])))).toEqual([]);
    expect(breakingChanges(base, withBody(str, object({ a: str }, ['a'])))).toEqual([
      'POST /things 200 body.b: removed',
    ]);
    expect(breakingChanges(base, withBody(str, object({ a: str, b: str }, ['a'])))).toEqual([
      'POST /things 200 body.b: may now be missing',
    ]);
  });

  it('reports a new required parameter, a new token requirement and a request body made required', () => {
    const base = operation({ requestBody: { content: {} }, responses: {} });
    const head = operation({
      security: [{ oauth: [] }],
      parameters: [{ name: 'tenant', in: 'header', required: true, schema: str }],
      requestBody: { required: true, content: {} },
      responses: {},
    });
    expect(breakingChanges(base, head)).toEqual([
      'POST /things: now needs a token',
      'POST /things header parameter tenant: now required',
      'POST /things request body: now required',
    ]);
  });
});

describe('compareSchemas', () => {
  it('lets a request accept more and a response promise less, never the other way', () => {
    const narrow = { enum: ['a', 'b'] };
    const wide = { enum: ['a', 'b', 'c'] };
    expect(compareSchemas(narrow, wide, 'request', 'x')).toEqual([]);
    expect(compareSchemas(wide, narrow, 'request', 'x')).toEqual(['x: no longer accepts "c"']);
    expect(compareSchemas(wide, narrow, 'response', 'x')).toEqual([]);
    expect(compareSchemas(narrow, wide, 'response', 'x')).toEqual(['x: may now be "c"']);
  });

  it('treats a response that may now be null as a break, and a request that may be null as fine', () => {
    const nullable = { anyOf: [str, { type: 'null' }] };
    expect(compareSchemas(str, nullable, 'response', 'x')).toEqual(['x: may now be null']);
    expect(compareSchemas(str, nullable, 'request', 'x')).toEqual([]);
  });

  it('allows integer to number in a request and reports number to integer', () => {
    expect(compareSchemas({ type: 'integer' }, { type: 'number' }, 'request', 'x')).toEqual([]);
    expect(compareSchemas({ type: 'number' }, { type: 'integer' }, 'request', 'x')).toEqual([
      'x: no longer accepts number',
    ]);
  });

  it('reports tighter request limits, a new pattern and a new format', () => {
    const base = { type: 'string', maxLength: 64 };
    expect(compareSchemas(base, { type: 'string', maxLength: 128 }, 'request', 'x')).toEqual([]);
    expect(
      compareSchemas(
        base,
        { type: 'string', maxLength: 32, pattern: '^[a-z]+$', format: 'uuid' },
        'request',
        'x',
      ),
    ).toEqual(['x: maxLength lowered to 32', 'x: pattern is now ^[a-z]+$', 'x: format is now uuid']);
    expect(
      compareSchemas({ type: 'integer', minimum: 0 }, { type: 'integer', minimum: 1 }, 'request', 'x'),
    ).toEqual(['x: minimum raised to 1']);
  });

  it('follows arrays and nested objects', () => {
    const base = { type: 'array', items: object({ id: str }, ['id']) };
    const head = { type: 'array', items: object({}, []) };
    expect(compareSchemas(base, head, 'response', 'x')).toEqual(['x[].id: removed']);
  });
});
