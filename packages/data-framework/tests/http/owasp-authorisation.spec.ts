import type { APIResponse } from '@playwright/test';
import { CLIENTS, type ClientId } from '../../src/auth';
import { stack } from '../../src/stack';
import { expect, test } from '../../src/fixtures';

// OWASP API Top 10, API1 (object level) and API5 (function level): who may call what.
//
// The matrix: each operation called as each kind of caller, and the exact status each must get.
// Writes need a token from Keycloak, for this API (audience order-service), with the catalog-admin
// role; anything less is refused with 401 (no or bad credentials) or 403 (a good token, wrong role).
// Reads are public by design: an order id or a customer id is a random UUID, and holding one is what
// lets a caller read it (as with a capability URL). Those rows say so, so a change to that is a
// decision and shows up here.
//
// Object level: a webhook belongs to the client that registered it. Another catalog admin cannot
// remove it, and gets the same 404 as for an id that does not exist, so it cannot tell them apart.

type Caller = 'anonymous' | 'no role' | 'other API' | 'catalog admin';
const callers: Record<Exclude<Caller, 'anonymous'>, ClientId> = {
  'no role': CLIENTS.storefront,
  'other API': CLIENTS.otherApi,
  'catalog admin': CLIENTS.catalogAdmin,
};

const someId = '00000000-0000-4000-8000-000000000000';

interface Row {
  operation: string;
  call: (headers: Record<string, string>) => Promise<APIResponse>;
  /** Expected status per caller. */
  expect: Record<Caller, number>;
}

test.describe(
  'OWASP API1 and API5: the authorisation matrix',
  { tag: ['@security', '@auth', '@http'] },
  () => {
    test.beforeEach(({ authEnabled }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
    });

    test.afterEach(async ({ db }) => {
      await db.query("DELETE FROM products WHERE sku LIKE 'AUTHZ-%'");
    });

    test('every operation answers each kind of caller as the matrix says', async ({ service, tokens }) => {
      const sku = `AUTHZ-${crypto.randomUUID().slice(0, 8)}`;
      const rows: Row[] = [
        {
          operation: 'GET /orders/{id} (public: the id is the capability)',
          call: (headers) => service.get(`/orders/${someId}`, { headers }),
          expect: { anonymous: 404, 'no role': 404, 'other API': 404, 'catalog admin': 404 },
        },
        {
          operation: 'GET /customers/{id}/orders (public: the id is the capability)',
          call: (headers) => service.get(`/customers/${someId}/orders`, { headers }),
          expect: { anonymous: 200, 'no role': 200, 'other API': 200, 'catalog admin': 200 },
        },
        {
          operation: 'PUT /products/{sku}',
          call: (headers) =>
            service.put(`/products/${sku}`, { headers, data: { name: 'Authz', priceCents: 100, stock: 1 } }),
          expect: { anonymous: 401, 'no role': 403, 'other API': 401, 'catalog admin': 201 },
        },
        {
          // Refused before the body is read; an admin's JSON body then gets 415 (it is not multipart).
          operation: 'POST /products/import',
          call: (headers) => service.post('/products/import', { headers, data: {} }),
          expect: { anonymous: 401, 'no role': 403, 'other API': 401, 'catalog admin': 415 },
        },
        {
          operation: 'POST /webhooks (with an invalid body, so nothing is registered)',
          call: (headers) => service.post('/webhooks', { headers, data: { url: 'not a url' } }),
          expect: { anonymous: 401, 'no role': 403, 'other API': 401, 'catalog admin': 400 },
        },
        {
          operation: 'DELETE /webhooks/{id}',
          call: (headers) => service.delete(`/webhooks/${someId}`, { headers }),
          expect: { anonymous: 401, 'no role': 403, 'other API': 401, 'catalog admin': 404 },
        },
      ];

      const seen: Record<string, Record<Caller, number>> = {};
      const wanted: Record<string, Record<Caller, number>> = {};
      for (const row of rows) {
        seen[row.operation] = {} as Record<Caller, number>;
        wanted[row.operation] = row.expect;
        for (const caller of Object.keys(row.expect) as Caller[]) {
          const headers = caller === 'anonymous' ? {} : await tokens.headers(callers[caller]);
          seen[row.operation]![caller] = (await row.call(headers)).status();
        }
      }
      // One comparison of the whole matrix: a failure shows every cell that changed at once.
      expect(seen).toEqual(wanted);
    });

    test('a refusal says why in the standard way: 401 with a challenge, 403 naming the role', async ({
      service,
      tokens,
    }) => {
      const put = (headers: Record<string, string>) =>
        service.put('/products/AUTHZ-REFUSED', { headers, data: { name: 'x', priceCents: 1, stock: 1 } });
      const anonymous = await put({});
      expect(anonymous.headers()['www-authenticate']).toMatch(/^Bearer realm="order-service"/);
      const noRole = await put(await tokens.headers(CLIENTS.storefront));
      expect(noRole.headers()['www-authenticate']).toContain('error="insufficient_scope"');
      expect((await noRole.json()).error).toBe('the catalog-admin role is required');
    });

    test("another catalog admin cannot remove a client's webhook, and cannot tell it exists", async ({
      tokens,
      service,
    }) => {
      test.skip(!stack.wiremockUrl, 'webhooks are off in this stack');
      const owner = await tokens.headers(CLIENTS.catalogAdmin);
      const otherAdmin = await tokens.headers(CLIENTS.refreshing);
      const registered = await service.post('/webhooks', {
        headers: owner,
        data: { url: `http://${stack.wiremockHost}:8080/hooks/${crypto.randomUUID()}` },
      });
      expect(registered.status()).toBe(201);
      const { id } = (await registered.json()) as { id: string };

      const byOther = await service.delete(`/webhooks/${id}`, { headers: otherAdmin });
      const unknown = await service.delete(`/webhooks/${crypto.randomUUID()}`, { headers: otherAdmin });
      expect([byOther.status(), await byOther.json()]).toEqual([unknown.status(), await unknown.json()]);
      expect(byOther.status()).toBe(404);

      expect((await service.delete(`/webhooks/${id}`, { headers: owner })).status()).toBe(204);
    });
  },
);
