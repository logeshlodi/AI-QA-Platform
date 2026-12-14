import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apdexOf, ApiChecks, ENDPOINT_SLOS, sloKey, templateOf } from '../../src/api-checks';
import { ContractChecker, type OpenApiDocument } from '../../src/openapi';

// The response checker with a hand-made OpenAPI document and fake responses; the fixture that runs it
// on every functional call is exercised by the whole data suite.

const document: OpenApiDocument = {
  openapi: '3.1.0',
  paths: {
    '/orders/{id}': {
      get: {
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['id', 'status'],
                  properties: { id: { type: 'string' }, status: { enum: ['confirmed', 'rejected'] } },
                },
              },
            },
          },
          '404': {},
        },
      },
    },
    '/orders': { post: { responses: { '202': {} } } },
  },
};

const response = (status: number, body: unknown, type = 'application/json') =>
  ({
    status: () => status,
    headers: () => ({ 'content-type': type }),
    json: async () => body,
    // Empty: the fake request did not go anywhere, so the checker falls back to the path asked for.
    url: () => '',
  }) as never;

/** A request context whose every call answers `answer` after `delayMs`. */
const fakeRequest = (answer: ReturnType<typeof response>, delayMs = 0) => ({
  // The checker reads the path from the first argument; the fake answers the same whatever it is.
  get: async (url: string) => {
    void url;
    await new Promise((r) => setTimeout(r, delayMs));
    return answer;
  },
  post: async (url: string) => (void url, answer),
  fetch: async (url: string, options: { method?: string }) => (void url, void options, answer),
  dispose: () => 'not checked',
});

describe('templateOf and sloKey', () => {
  it('matches a segment only when it fits the declared format (uuid, pattern)', () => {
    const typed = {
      openapi: '3.1.0',
      paths: {
        '/orders/{id}': {
          get: { parameters: [{ name: 'id', in: 'path', schema: { format: 'uuid' } }], responses: {} },
        },
        '/products/{sku}': {
          get: {
            parameters: [{ name: 'sku', in: 'path', schema: { pattern: '^[A-Z0-9-]{1,8}$' } }],
            responses: {},
          },
        },
      },
    } as unknown as OpenApiDocument;
    expect(templateOf(typed, '/orders/0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11')).toBe('/orders/{id}');
    expect(templateOf(typed, "/orders/'%20OR%201=1")).toBeUndefined();
    expect(templateOf(typed, '/products/MUG-1')).toBe('/products/{sku}');
    expect(templateOf(typed, '/products/..%2Fetc')).toBeUndefined();
  });

  it('matches a concrete path to its template, and leaves undocumented paths out', () => {
    expect(templateOf(document, '/orders/abc-123')).toBe('/orders/{id}');
    expect(templateOf(document, '/orders?x=1')).toBe('/orders');
    expect(templateOf(document, '/orders/abc/events')).toBeUndefined();
    expect(sloKey('get', '/orders/{id}')).toBe('GET /orders/:id');
  });

  it('classifies a time the Apdex way, with the objective as T', () => {
    expect([apdexOf(200, 200), apdexOf(201, 200), apdexOf(800, 200), apdexOf(801, 200)]).toEqual([
      'satisfied',
      'tolerated',
      'tolerated',
      'frustrated',
    ]);
  });
});

describe('ApiChecks', () => {
  const checks = () => new ApiChecks(new ContractChecker(document));

  it('passes an answer the document describes', async () => {
    const c = checks();
    await c.wrap(fakeRequest(response(200, { id: 'a', status: 'confirmed' }))).get('/orders/a');
    expect(await c.violations()).toEqual([]);
    expect((await c.settle())[0]).toMatchObject({
      template: '/orders/{id}',
      slo: { p95: 200, apdex: 'satisfied' },
    });
  });

  it('names a body that breaks the schema, and a status the document does not list', async () => {
    const c = checks();
    const api = c.wrap(fakeRequest(response(200, { id: 'a', status: 'pending' })));
    await api.get('/orders/a');
    await c.wrap(fakeRequest(response(500, {}))).get('/orders/b');
    const found = await c.violations();
    expect(found).toHaveLength(2);
    expect(found[0]).toMatch(
      /^GET \/orders\/a → 200 — 200 body \/status: must be equal to one of the allowed values breaks/,
    );
    expect(found[1]).toMatch(/status 500 is not documented \(documented: 200, 404\)/);
  });

  it('fails a call slower than four times its objective, and only that', async () => {
    const c = checks();
    await c.wrap(fakeRequest(response(404, {}), 850)).get('/orders/slow');
    const [violation] = await c.violations();
    expect(violation).toMatch(/^GET \/orders\/slow → 404 — \d+ ms breaks "within 4 × its 200 ms objective"/);
  });

  it('leaves slow calls out, but keeps schema problems, when asked for the contract only', async () => {
    const c = checks();
    await c.wrap(fakeRequest(response(404, {}), 850)).get('/orders/slow');
    await c.wrap(fakeRequest(response(200, { id: 'a', status: 'pending' }))).get('/orders/a');
    expect(await c.violations()).toHaveLength(2);
    const contractOnly = await c.violations({ latency: false });
    expect(contractOnly).toHaveLength(1);
    expect(contractOnly[0]).toMatch(/^GET \/orders\/a → 200 — 200 body \/status/);
  });

  it('does not check a path the service does not document, or members that are not calls', async () => {
    const c = checks();
    const api = c.wrap(fakeRequest(response(404, 'nope', 'text/plain')));
    await api.get('/nowhere');
    expect(api.dispose()).toBe('not checked');
    expect(await c.violations()).toEqual([]);
    expect(c.calls[0]?.template).toBeUndefined();
  });

  it('checks a followed redirect against where it ended, not where it started', async () => {
    const c = checks();
    const ended = {
      ...(response(200, { id: 'a', status: 'confirmed' }) as object),
      url: () => 'http://service/orders/a',
    };
    await c.wrap(fakeRequest(ended as never)).get('/orders/a/status');
    expect(await c.violations()).toEqual([]);
    expect(c.calls[0]).toMatchObject({ path: '/orders/a', template: '/orders/{id}' });
  });

  it('does not check a method the document does not list for a path, e.g. TRACE /orders', async () => {
    const c = checks();
    await c.wrap(fakeRequest(response(404, {}))).fetch('/orders/a', { method: 'TRACE' });
    expect(await c.violations()).toEqual([]);
  });
});

describe('the objectives match the k6 load profiles', () => {
  it('ENDPOINT_SLOS is the table in packages/load-tests/scripts/lib/slo.js', () => {
    const source = readFileSync(new URL('../../../load-tests/scripts/lib/slo.js', import.meta.url), 'utf8');
    const table = /export const ENDPOINTS = (\{[\s\S]*?\n\});/.exec(source)?.[1];
    expect(table, 'slo.js still exports ENDPOINTS').toBeDefined();
    // The literal is plain data (strings and numbers); read it as JSON after quoting its keys.
    const json = table!
      .replace(/(\w+):/g, '"$1":')
      .replace(/'/g, '"')
      .replace(/,(\s*[}\]])/g, '$1');
    expect(JSON.parse(json)).toEqual(ENDPOINT_SLOS);
  });
});
