import { describe, expect, it } from 'vitest';
import { CONFIRMED_ORDER_ID, exampleOrder, PACT_PRODUCT, PLACED_ORDER_ID } from '../../src/examples';
import { OrderRefusedError, StorefrontClient } from '../../src/storefront-client';

// The storefront team's position before the order service exists: only its OpenAPI document. Prism
// (stoplight/prism) serves that document as a mock: it answers each operation with a response built
// from the documented schema, and refuses a request the document does not allow (with the 400 the
// document gives for a bad order) or that lacks a token the document asks for (401). Running the real client against it shows the client and the
// document agree, from the start, with no service, database or Kafka.
//
// CI's contracts job starts Prism and sets PRISM_URL; without it these tests are skipped:
//   pnpm -s contract:openapi print > /tmp/openapi.json
//   docker run --rm -p 4010:4010 -v /tmp:/spec:ro stoplight/prism:5.15.10 mock -h 0.0.0.0 /spec/openapi.json
//   PRISM_URL=http://localhost:4010 pnpm --filter @aiqa/contract-tests test:mock

const PRISM = process.env.PRISM_URL;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe.skipIf(!PRISM)('storefront client against a Prism mock of the order service', () => {
  const client = new StorefrontClient(PRISM ?? 'http://unused', async () => 'mock-access-token');

  it('places an order and reads an order, from the documented responses alone', async () => {
    const { orderId } = await client.placeOrder(exampleOrder(PLACED_ORDER_ID));
    expect(orderId).toMatch(UUID);
    const order = await client.getOrder(CONFIRMED_ORDER_ID);
    expect(order?.id).toMatch(UUID);
    expect(['confirmed', 'rejected']).toContain(order?.status);
    expect(order?.lines.length).toBeGreaterThan(0);
  });

  it('saves a product with a token', async () => {
    const saved = await client.saveProduct(PACT_PRODUCT);
    expect(typeof saved.priceCents).toBe('number');
  });

  it('is refused by the mock for an order the document does not allow', async () => {
    const order = exampleOrder(PLACED_ORDER_ID);
    // quantity has a minimum of 1 in the document; Prism checks requests against it and answers with
    // the 400 the document lists for a bad order, which the client turns into a refusal.
    order.lines[0]!.quantity = 0;
    await expect(client.placeOrder(order)).rejects.toBeInstanceOf(OrderRefusedError);
  });

  it('is refused by the mock for a catalogue change without a token', async () => {
    await expect(new StorefrontClient(PRISM ?? 'http://unused').saveProduct(PACT_PRODUCT)).rejects.toThrow(
      /answered 401/,
    );
  });
});
