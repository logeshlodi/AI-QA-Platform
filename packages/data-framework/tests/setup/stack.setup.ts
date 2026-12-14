import { test as setup, expect } from '@playwright/test';
import { stack } from '../../src/stack';

// Fails fast, with the fix in the message, when the Docker stack is not running.
setup('the order service and its stack are up', async ({ request }) => {
  await expect
    .poll(
      async () => {
        try {
          return (await request.get(`${stack.serviceUrl}/health`, { timeout: 3_000 })).status();
        } catch {
          return 0;
        }
      },
      {
        message: `order service not ready at ${stack.serviceUrl}/health. Start the stack: npx pnpm stack:up`,
        timeout: 60_000,
      },
    )
    .toBe(200);
});

// Warms the service before the suites start timing calls against its objectives (api-checks.ts):
// a fresh stack's first orders pay for Kafka's producer connecting and its metadata, and on a laptop
// one took 1.5 s, over four times the 300 ms objective. Objectives describe a warm service, so a few
// orders go through first, each to a decision. They name a sku no test uses, so each is rejected and
// moves no stock.
setup('the order service is warm', async ({ request }) => {
  for (let i = 0; i < 5; i++) {
    const id = crypto.randomUUID();
    const placed = await request.post(`${stack.serviceUrl}/orders`, {
      data: {
        id,
        customerId: crypto.randomUUID(),
        currency: 'USD',
        totalCents: 100,
        lines: [{ sku: 'WARM-UP-0', quantity: 1, unitPriceCents: 100 }],
      },
    });
    expect(placed.status()).toBe(202);
    await expect.poll(async () => (await request.get(`${stack.serviceUrl}/orders/${id}`)).status()).toBe(200);
  }
});
