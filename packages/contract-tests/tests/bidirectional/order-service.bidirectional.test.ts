import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openApiDocument } from '@aiqa/order-service/api';
import { asyncApiDocument } from '@aiqa/order-service/asyncapi';
import { checkHttpPact, checkMessagePact, pactFile } from '../../src/bidirectional';

// Bi-directional: each consumer's pact against the order service's published documents, with no
// service running. The pacts come from the consumer tests (`pnpm test:contract:consumer` first). The
// document is built with auth, as the running service builds it, so a token the storefront forgets to
// send on a protected route is caught here too.

const pact = (consumer: string) => {
  const file = path.resolve(__dirname, `../../pacts/${consumer}-order-service.json`);
  if (!existsSync(file)) throw new Error(`${file} is missing: run pnpm test:contract:consumer first`);
  return pactFile.parse(JSON.parse(readFileSync(file, 'utf8')));
};

const openApi = openApiDocument({
  auth: {
    issuer: 'http://localhost:8180/realms/aiqa',
    audience: 'order-service',
    jwksUrl: 'http://localhost:8180/certs',
  },
});

describe('the pacts against the order service documents', () => {
  it("the storefront's HTTP pact asks only for what the OpenAPI document promises", () => {
    const storefront = pact('storefront');
    expect(storefront.interactions.length).toBeGreaterThan(0);
    expect(checkHttpPact(storefront, openApi)).toEqual([]);
  });

  it('the notifications pact expects only events the AsyncAPI document says the service sends', () => {
    const notifications = pact('notifications');
    expect(notifications.interactions.length).toBeGreaterThan(0);
    expect(checkMessagePact(notifications, asyncApiDocument())).toEqual([]);
  });
});
