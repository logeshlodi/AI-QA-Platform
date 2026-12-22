// The data fixtures: database and broker clients, the service's OpenAPI document, fresh products
// and webhook deliveries.
import { test as base, expect, type APIRequestContext } from '@playwright/test';
import { aProduct, type Product } from '@aiqa/test-data-engine';
import { correlated, testCorrelation, type Correlation, type ApiCallLog } from '@aiqa/shared';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { MongoClient, type Db } from 'mongodb';
import pg from 'pg';
import { CLIENTS } from './auth';
import { TokenManager } from './token-manager';
import { ApiChecks } from './api-checks';
import { KafkaBus } from './bus';
import { ContractChecker, type OpenApiDocument } from './openapi';
import { OrdersClient } from './grpc';
import { RabbitBus } from './rabbit';
import { stack, TOPICS } from './stack';

interface WorkerFixtures {
  db: pg.Pool;
  mongo: Db;
  bus: KafkaBus;
  /** The service's own OpenAPI document (GET /openapi.json), ready to check responses against. */
  contract: ContractChecker;
  /** Whether the service asks for tokens on product writes (its OpenAPI document says so). */
  authEnabled: boolean;
  /** Access tokens per Keycloak client, fetched once per worker and refreshed before they expire. */
  tokens: TokenManager;
}

/** One POST the order service made to the webhook receiver. */
export interface WebhookDelivery {
  headers: http.IncomingHttpHeaders;
  body: string;
}

interface TestFixtures {
  /**
   * Checks every answer `service` and `catalogAdmin` get against the OpenAPI document and the endpoint's
   * latency objective (api-checks.ts); attached as api-checks.json, and fails the test on a violation.
   */
  apiChecks: ApiChecks;
  /** This test's request id and trace id; `service` and `catalogAdmin` send them on every call. */
  correlation: { correlation: Correlation; record: (log: ApiCallLog) => void };
  service: APIRequestContext;
  /** The service as a catalog-admin client: a Keycloak token on every request when auth is on. */
  catalogAdmin: APIRequestContext;
  /** Puts products in the catalogue for this test only, with unique SKUs, and removes them after. */
  stockProducts: (products: Product[]) => Promise<Product[]>;
  /** The order service's gRPC API. */
  orders: OrdersClient;
  /** RabbitMQ for this test: its queues and exchanges are deleted when it ends. */
  rabbit: RabbitBus;
  /** A seed for this test's data, recorded on the test so a failure can be replayed with AIQA_SEED. */
  seed: number;
  /**
   * An HTTP server in this process that records every POST, for webhook deliveries. Its url uses
   * stack.webhookHost, the name the order service can reach this run by.
   */
  webhookReceiver: { url: string; deliveries: WebhookDelivery[] };
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  db: [
    async ({}, use) => {
      const pool = new pg.Pool({ connectionString: stack.databaseUrl, max: 4 });
      await use(pool);
      await pool.end();
    },
    { scope: 'worker' },
  ],
  mongo: [
    async ({}, use) => {
      const client = await MongoClient.connect(stack.mongoUrl);
      await use(client.db(stack.mongoDb));
      await client.close();
    },
    { scope: 'worker' },
  ],
  bus: [
    async ({}, use) => {
      const bus = new KafkaBus(stack.kafkaBrokers);
      await bus.connect([TOPICS.confirmed, TOPICS.rejected, TOPICS.deadLetter]);
      await use(bus);
      await bus.disconnect();
    },
    { scope: 'worker', timeout: 60_000 },
  ],
  contract: [
    async ({ playwright }, use) => {
      const request = await playwright.request.newContext({ baseURL: stack.serviceUrl });
      const response = await request.get('/openapi.json');
      if (!response.ok()) throw new Error(`GET /openapi.json answered ${response.status()}`);
      const document = (await response.json()) as OpenApiDocument;
      await request.dispose();
      await use(new ContractChecker(document));
    },
    { scope: 'worker' },
  ],
  tokens: [
    async ({}, use) => {
      await use(new TokenManager());
    },
    { scope: 'worker' },
  ],
  authEnabled: [
    async ({ contract }, use) => {
      await use('securitySchemes' in ((contract.document as { components?: object }).components ?? {}));
    },
    { scope: 'worker' },
  ],
  correlation: async ({}, use, testInfo) => {
    const t = testCorrelation(testInfo);
    await use(t);
    await t.done();
  },
  apiChecks: async ({ contract }, use, testInfo) => {
    const checks = new ApiChecks(contract);
    await use(checks);
    const calls = await checks.settle();
    if (calls.length === 0) return;
    await testInfo.attach('api-checks.json', {
      body: JSON.stringify(calls, null, 2),
      contentType: 'application/json',
    });
    // Report only where slowness or odd answers are the point, or when asked to (AIQA_API_CHECKS=report).
    const reportOnly =
      process.env.AIQA_API_CHECKS === 'report' ||
      testInfo.project.name === 'faults' ||
      testInfo.annotations.some((a) => a.type === 'api-checks' && a.description === 'off');
    const schemaOnly = testInfo.annotations.some(
      (a) => a.type === 'api-checks' && a.description === 'schema only',
    );
    const violations = await checks.violations();
    if (violations.length === 0) return;
    const failing = reportOnly ? [] : await checks.violations({ latency: !schemaOnly });
    if (failing.length < violations.length) {
      testInfo.annotations.push({
        type: 'api-checks',
        description: `${violations.length - failing.length} reported, not failed`,
      });
    }
    // Only a test that otherwise passed is failed for this: a failing test already says what broke.
    if (failing.length > 0 && testInfo.status === testInfo.expectedStatus)
      throw new Error(failing.join('\n'));
  },
  catalogAdmin: async ({ playwright, authEnabled, correlation, tokens, apiChecks }, use) => {
    const headers = authEnabled ? await tokens.headers(CLIENTS.catalogAdmin) : undefined;
    const request = await playwright.request.newContext({
      baseURL: stack.serviceUrl,
      extraHTTPHeaders: headers,
    });
    await use(correlated(apiChecks.wrap(request), correlation.correlation, correlation.record));
    // The checks read response bodies, which go when the context is disposed.
    await apiChecks.settle();
    await request.dispose();
  },
  service: async ({ playwright, correlation, apiChecks }, use) => {
    const request = await playwright.request.newContext({ baseURL: stack.serviceUrl });
    await use(correlated(apiChecks.wrap(request), correlation.correlation, correlation.record));
    // The checks read response bodies, which go when the context is disposed.
    await apiChecks.settle();
    await request.dispose();
  },
  orders: async ({}, use) => {
    const client = new OrdersClient(stack.grpcAddress);
    await use(client);
    client.close();
  },
  rabbit: async ({}, use) => {
    const rabbit = new RabbitBus(stack.rabbitmqUrl);
    await rabbit.connect();
    await use(rabbit);
    await rabbit.disconnect();
  },
  webhookReceiver: async ({}, use) => {
    const deliveries: WebhookDelivery[] = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk: string) => (body += chunk));
      req.on('end', () => {
        deliveries.push({ headers: req.headers, body });
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));
    const { port } = server.address() as AddressInfo;
    await use({ url: `http://${stack.webhookHost ?? 'localhost'}:${port}/order-events`, deliveries });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  },
  seed: async ({}, use, testInfo) => {
    const fromEnv = Number(process.env.AIQA_SEED);
    const seed = Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : Math.floor(Math.random() * 2 ** 31);
    testInfo.annotations.push({ type: 'seed', description: `AIQA_SEED=${seed}` });
    await use(seed);
  },
  stockProducts: async ({ db }, use) => {
    const added: string[] = [];
    await use(async (products) => {
      for (const p of products) {
        await db.query('INSERT INTO products (sku, name, price_cents, stock) VALUES ($1, $2, $3, $4)', [
          p.sku,
          p.name,
          p.priceCents,
          p.stock,
        ]);
        added.push(p.sku);
      }
      return products;
    });
    // Order lines keep their SKU as text, so products can go once the test is done.
    if (added.length > 0) await db.query('DELETE FROM products WHERE sku = ANY($1)', [added]);
  },
});

export { expect };

/** Fresh products for one test: random SKUs never collide with another test's. */
export const freshProducts = (seed: number, count: number, overrides: Partial<Product> = {}): Product[] =>
  aProduct(seed).with(overrides).buildMany(count);
