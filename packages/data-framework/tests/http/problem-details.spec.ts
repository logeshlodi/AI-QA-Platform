import { anOrder } from '@aiqa/test-data-engine';
import type { APIResponse } from '@playwright/test';
import type { ContractChecker } from '../../src/openapi';
import { expect, test } from '../../src/fixtures';

// Problem details (RFC 9457): a client that sends Accept: application/problem+json gets errors as
// type, title, status, detail and instance; any other client keeps { "error": "..." }. Both shapes
// are in the OpenAPI document, and each answer is checked against it.

const PROBLEM = { accept: 'application/problem+json' };

async function expectToMatch(contract: ContractChecker, method: string, path: string, response: APIResponse) {
  const result = await contract.check(method, path, response);
  expect(result.problems, `${method} ${path} -> ${response.status()}`).toEqual([]);
}

test.describe(
  'Order service problem details (RFC 9457)',
  { tag: ['@http', '@contract', '@regression', '@team-orders'] },
  () => {
    test('a 404 is problem details to a client that asks, and the older shape to one that does not', async ({
      service,
      contract,
    }) => {
      const id = crypto.randomUUID();
      const asked = await service.get(`/orders/${id}`, { headers: PROBLEM });
      expect(asked.status()).toBe(404);
      expect(asked.headers()['content-type']).toBe('application/problem+json');
      expect(await asked.json()).toEqual({
        type: expect.stringMatching(/^https:\/\/.+#not-found$/),
        title: 'Not Found',
        status: 404,
        detail: 'order not found',
        instance: `/orders/${id}`,
        error: 'order not found',
      });
      await expectToMatch(contract, 'GET', '/orders/{id}', asked);

      const plain = await service.get(`/orders/${id}`);
      expect(plain.headers()['content-type']).toBe('application/json');
      expect(await plain.json()).toEqual({ error: 'order not found' });
      await expectToMatch(contract, 'GET', '/orders/{id}', plain);
    });

    test('a refused order explains what is wrong in detail', async ({ service, contract, seed }) => {
      const { id, customerId, currency, totalCents, lines } = anOrder(seed).build();
      const response = await service.post('/orders', {
        headers: PROBLEM,
        data: { id, customerId, currency, totalCents: totalCents + 1, lines },
      });
      expect(response.status()).toBe(400);
      const problem = await response.json();
      expect(problem).toMatchObject({ title: 'Bad Request', status: 400, instance: '/orders' });
      expect(problem.detail).toContain('totalCents does not match the lines');
      await expectToMatch(contract, 'POST', '/orders', response);
    });

    test('a 401 keeps its WWW-Authenticate challenge alongside the problem details', async ({
      service,
      contract,
      authEnabled,
    }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth');
      const response = await service.put('/products/problem-details-check', {
        headers: PROBLEM,
        data: { name: 'x', priceCents: 100, stock: 1 },
      });
      expect(response.status()).toBe(401);
      expect(response.headers()['www-authenticate']).toMatch(/^Bearer realm="order-service"/);
      expect(await response.json()).toMatchObject({ status: 401, title: 'Unauthorized' });
      await expectToMatch(contract, 'PUT', '/products/{sku}', response);
    });
  },
);
