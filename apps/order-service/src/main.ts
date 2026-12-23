// First: tracing patches pg and mongodb as they load.
import {
  currentTraceId,
  inClientSpan,
  inMessageSpan,
  outsideTrace,
  shutdownTracing,
  traceHeaders,
} from './tracing';
import http from 'node:http';
import { Session } from 'node:inspector/promises';
import { WebSocketServer } from 'ws';
import {
  Admin,
  Consumer,
  Producer,
  stringDeserializers,
  stringSerializers,
  type Message,
  type MessagesStream,
} from '@platformatic/kafka';
import { config, TOPICS } from './config';
import { openApiDocument, type OrderAccepted, type ProductView } from './api';
import { authConfigFromEnv, challenge, createAuthorizer, type DpopRequest } from './auth';
import { placedOrder, productUpsert } from './contract';
import { createGraphQl, SDL, type GraphQlRequest } from './graphql';
import { GraphQLError } from 'graphql';
import { useServer as useGraphQlWs } from 'graphql-ws/use/ws';
import {
  decodeCursor,
  importProducts,
  listCustomerOrders,
  listProducts,
  migrate,
  mongo,
  pool,
  readOrder,
  readProduct,
  recordAudit,
  saveOrder,
  type ProductRow,
  writeProduct,
} from './db';
import {
  handlingRetries,
  observeOutbox,
  observePayments,
  observeRuntime,
  ordersProcessed,
  outboxFailures,
  outboxSent,
  paymentCalls,
  httpResponses,
  processingSeconds,
  shutdownMetrics,
} from './metrics';
import { isTransient, retryTransient } from './resilience';
import { OutboxRelay, postgresOutboxStore } from './outbox';
import { createPaymentGateway, paymentConfigFromEnv } from './payments';
import { PartitionWorkers } from './partitions';
import { startGrpc } from './grpc';
import { rabbitNotifier, silentNotifier } from './notifications';
import {
  callerTraceId,
  currentRequestId,
  requestIdFrom,
  requestIdHeader,
  traceIdFrom,
  withRequestContext,
} from './correlation';
import {
  clientIdFrom,
  etagOf,
  matchesIfMatch,
  matchesIfNoneMatch,
  nextLink,
  parseOrderListQuery,
  routeOf,
  parseProductCsv,
  PendingOrders,
  RateLimiter,
  resolveVersion,
  sseEvent,
} from './http-behaviour';
import { PROBLEM_TYPE, problem, wantsProblem } from './problem';
import { keepIdleConnections } from './keep-alive';
import { trackConnections } from './shutdown';
import { Webhooks } from './webhooks';
import {
  checkApiKey,
  checkClientCertificate,
  edgeCertificate,
  checkDigest,
  checkSignature,
  KeyQuotas,
  NonceCounts,
  NonceStore,
  partnerConfigFromEnv,
  type Refusal,
} from './partner';
import { createOrderFlow } from './order-flow';
import { scrub, scrubFields } from './log-redaction';

const kafka = { clientId: 'order-service', bootstrapBrokers: config.kafkaBrokers };
const producer = new Producer({ ...kafka, idempotent: true, serializers: stringSerializers });
const consumer = new Consumer({ ...kafka, groupId: 'order-service', deserializers: stringDeserializers });
let ready = false;

const notifier = config.rabbitmqUrl
  ? rabbitNotifier(config.rabbitmqUrl, (m, e) => log(m, e))
  : silentNotifier;

// Product writes need a Keycloak token with the catalog-admin role when AUTH_ISSUER is set.
const authConfig = authConfigFromEnv();
const authorize = authConfig ? createAuthorizer(authConfig) : undefined;
// Partner credentials (partner.ts): API keys, signed requests and Digest, each on its own route.
const partner = partnerConfigFromEnv();
const keyQuotas = new KeyQuotas();
const signatureNonces = new NonceStore();
const digestCounts = new NonceCounts();
const rateLimiter = new RateLimiter(config.rateLimit, config.rateLimitWindowMs);

// One JSON object per line. traceId lets Grafana jump from a log line to its trace (the service's own
// trace when tracing is on, else the caller's from traceparent); requestId finds every line of one test.
// Every line is scrubbed of personal data and secrets on the way out (log-redaction.ts).
const log = (message: string, extra: Record<string, unknown> = {}) =>
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      message: scrub(message),
      requestId: currentRequestId(),
      traceId: currentTraceId() ?? callerTraceId(),
      ...(scrubFields(extra) as Record<string, unknown>),
    }),
  );

const webhooks = new Webhooks(config.webhookAllowedHosts, log);

// Trace context and the request id travel together on every message the service publishes.
const messageHeaders = () => ({ ...traceHeaders(), ...requestIdHeader() });

// The current trace travels with the message, so the consumer's work joins the same trace.
const publish = (topic: string, key: string, value: unknown) =>
  producer.send({ messages: [{ topic, key, value: JSON.stringify(value), headers: messageHeaders() }] });

// The payment gateway (payments.ts), when PAYMENT_URL is set: timeout, retries, circuit breaker and
// bulkhead around each call. In the Docker stack it is WireMock behind Toxiproxy.
const paymentConfig = paymentConfigFromEnv();
const payments = paymentConfig
  ? createPaymentGateway(paymentConfig, {
      trace: inClientSpan,
      onCall: (operation, outcome, seconds) => paymentCalls.record(seconds, { operation, outcome }),
      onBreakerChange: (state) => log('payment circuit changed', { state }),
    })
  : undefined;
if (payments) observePayments(payments);

// The outbox relay: sends what saveOrder wrote with each decision. The message's own headers go with
// it, so the event joins the order's trace even when it is sent seconds later.
const relay = new OutboxRelay(postgresOutboxStore(pool), {
  handlers: {
    kafka: async (row) => {
      const { topic, key, value } = row.payload as { topic: string; key: string; value: unknown };
      await producer.send({ messages: [{ topic, key, value: JSON.stringify(value), headers: row.headers }] });
    },
    rabbit: async (row) => {
      const { routingKey, messageId, value } = row.payload as {
        routingKey: string;
        messageId: string;
        value: unknown;
      };
      await notifier.publish(routingKey, messageId, value, row.headers);
    },
    'payment-void': async (row) => {
      const { authorisationId, orderId } = row.payload as { authorisationId: string; orderId: string };
      // Without a gateway nothing was authorised; a row can only be here from a run that had one.
      if (!payments) throw new Error('payment-void with no PAYMENT_URL set');
      await payments.void(authorisationId, orderId);
    },
  },
  onSent: (row) => outboxSent.add(1, { kind: row.kind }),
  onFailed: (row, error, givenUp) => {
    outboxFailures.add(1, { kind: row.kind, given_up: String(givenUp) });
    log(givenUp ? 'outbox row given up' : 'outbox row failed; will retry', {
      id: row.id,
      kind: row.kind,
      attempts: row.attempts,
      error: error.message,
    });
  },
});
observeOutbox(async () => {
  const r = await pool.query<{ rows: string; oldest: number | null }>(
    `SELECT count(*) AS rows, extract(epoch FROM now() - min(created_at)) AS oldest
     FROM outbox WHERE sent_at IS NULL AND failed_at IS NULL`,
  );
  return { rows: Number(r.rows[0]?.rows ?? 0), oldestSeconds: Number(r.rows[0]?.oldest ?? 0) };
});

// The order flow (order-flow.ts) with the real Postgres, MongoDB, Kafka and RabbitMQ behind it. The
// component tests run the same flow against in-memory stand-ins.
const orderFlow = createOrderFlow({
  saveOrder,
  recordAudit,
  publish,
  notifier,
  ...(payments ? { payments } : {}),
  outboxReady: () => outsideTrace(() => relay.kick()),
  deliverWebhook: (type, data) => void webhooks.deliver(type, data),
  messageHeaders,
  log,
  metrics: {
    processed: (outcome) => ordersProcessed.add(1, { outcome }),
    retried: () => handlingRetries.add(1),
    seconds: (seconds, outcome) => processingSeconds.record(seconds, { outcome }),
  },
  retry: { maxMs: config.dependencyRetryMs },
});
const handle = orderFlow.handle;

// nosniff and same-origin on every response: the two hardening headers the ZAP scan asked for.
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
};

const json = (
  res: http.ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) => {
  res
    .writeHead(status, { 'content-type': 'application/json', ...SECURITY_HEADERS, ...headers })
    .end(JSON.stringify(body));
};

/** An error answer: problem details (RFC 9457) when the caller asks for them, else `{ error }`. */
const fail = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  status: number,
  message: string,
  headers: Record<string, string> = {},
) => {
  if (!wantsProblem(req.headers.accept)) return json(res, status, { error: message }, headers);
  res
    .writeHead(status, { 'content-type': PROBLEM_TYPE, ...SECURITY_HEADERS, ...headers })
    .end(JSON.stringify(problem(status, message, (req.url ?? '').split('?')[0])));
};

/**
 * A 200 with an ETag, or 304 and no body when the caller already has this version (If-None-Match).
 * no-cache: a client may keep the copy but must ask again each time, because an order changes.
 */
const cached = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  body: unknown,
  headers: Record<string, string> = {},
) => {
  const text = JSON.stringify(body);
  const etag = etagOf(text);
  const common = { etag, 'cache-control': 'no-cache', ...SECURITY_HEADERS, ...headers };
  if (matchesIfNoneMatch(req.headers['if-none-match'], etag)) return void res.writeHead(304, common).end();
  res.writeHead(200, { 'content-type': 'application/json', ...common }).end(text);
};

/** Liveness, readiness and the older combined check: polled every few seconds, so never logged. */
const PROBES = new Set(['/health', '/livez', '/readyz']);

/** Ends every open Server-Sent Events stream; called on shutdown so the HTTP drain is not held up. */
const eventStreams = new Set<() => void>();

const MAX_BODY_BYTES = 64 * 1024;

/** A product CSV upload may be larger than a JSON body: about 10,000 products. */
const MAX_UPLOAD_BYTES = 1024 * 1024;

/** Reads a whole body, refusing it with 413 as soon as it passes `limit` (not after reading it all). */
async function readBody(req: http.IncomingMessage, limit = MAX_BODY_BYTES): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw Object.assign(new Error('request body too large'), { status: 413 });
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Reads a JSON body. Returns undefined for a body that is not JSON; rejects one that is too large. */
async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const body = await readBody(req);
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
}

/** A product as GET /products/{sku} shows it; its ETag is what If-Match must name. */
const productEtag = (p: ProductRow) =>
  etagOf(JSON.stringify({ sku: p.sku, name: p.name, priceCents: p.priceCents, stock: p.stock }));

/** Orders accepted with 202 and not yet seen decided, for GET /orders/{id}/status. */
const pending = new PendingOrders();

/** Samples the service's own CPU for a while with V8's profiler (node:inspector). */
async function cpuProfile(seconds: number): Promise<unknown> {
  const session = new Session();
  session.connect();
  try {
    await session.post('Profiler.enable');
    await session.post('Profiler.start');
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    const { profile } = await session.post('Profiler.stop');
    return profile;
  } finally {
    session.disconnect();
  }
}

const issues = (error: { issues: { message: string }[] }) => error.issues.map((i) => i.message).join('; ');

const server = http.createServer((req, res) => {
  // Health checks every few seconds would drown out the requests that matter.
  if (PROBES.has(req.url ?? '')) return void route(req, res);
  const requestId = requestIdFrom(req.headers['x-request-id']);
  res.setHeader('x-request-id', requestId);
  const started = performance.now();
  res.on('finish', () => {
    httpResponses.add(1, {
      method: req.method ?? 'GET',
      route: routeOf(req.url ?? ''),
      status_class: `${Math.floor(res.statusCode / 100)}xx`,
    });
    return withRequestContext({ requestId, callerTraceId: traceIdFrom(req.headers.traceparent) }, () =>
      log('http request', {
        method: req.method,
        path: (req.url ?? '').split('?')[0],
        status: res.statusCode,
        ms: Math.round(performance.now() - started),
      }),
    );
  });
  void withRequestContext({ requestId, callerTraceId: traceIdFrom(req.headers.traceparent) }, () =>
    route(req, res),
  );
});

/** A partner's stock update: the new stock count, with the same bounds as a product's. */
const stockUpdate = productUpsert.pick({ stock: true }).strict();

/** One product's stock, for a partner: the sku and the count, nothing else of the catalogue. */
async function stockOf(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  sku: string,
  headers: Record<string, string> = {},
): Promise<void> {
  const found = await readProduct(sku);
  if (!found) return fail(req, res, 404, 'product not found', headers);
  return json(res, 200, { sku: found.sku, stock: found.stock }, { 'cache-control': 'no-store', ...headers });
}

/**
 * What a DPoP proof must name: the method and the URL the client called. The URL is rebuilt from the
 * Host header and the path (the service is called directly over HTTP); the proof's own htu must match.
 */
function dpopRequest(req: http.IncomingMessage): DpopRequest {
  const proof = req.headers.dpop;
  return {
    method: req.method ?? 'GET',
    url: `http://${req.headers.host ?? 'localhost'}${(req.url ?? '/').split('?')[0]}`,
    proof: Array.isArray(proof) ? proof[0] : proof,
    certificateSha256: edgeCertificate(partner, req.headers)?.fingerprint,
  };
}

/**
 * The catalog admin's token subject (who is calling), or undefined after sending the 401 or 403 itself.
 * With auth off there is no subject, and `{}` lets the call through.
 */
async function admin(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<{ subject?: string } | undefined> {
  if (!authorize) return {};
  const decision = await authorize(req.headers.authorization, 'catalog-admin', dpopRequest(req));
  if (decision.ok) return decision.subject ? { subject: decision.subject } : {};
  fail(req, res, decision.status, decision.description, { 'www-authenticate': challenge(decision) });
  return undefined;
}

/** Answers false when the caller may manage the catalogue; otherwise sends the 401 or 403 itself. */
async function deniedAdmin(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  if (!authorize) return false;
  const decision = await authorize(req.headers.authorization, 'catalog-admin', dpopRequest(req));
  if (decision.ok) return false;
  fail(req, res, decision.status, decision.description, { 'www-authenticate': challenge(decision) });
  return true;
}

/**
 * Server-Sent Events GET /orders/{id}/events: the WebSocket stream's twin for clients that only
 * speak plain HTTP. A `status` event with "pending", then "confirmed" or "rejected", then the stream
 * ends; a `timeout` event and the end after 30 s undecided.
 */
function streamOrderEvents(res: http.ServerResponse, id: string): void {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    // Proxies such as nginx buffer responses by default, which would hold the events back.
    'x-accel-buffering': 'no',
    ...SECURITY_HEADERS,
  });
  let last = '';
  let timer: NodeJS.Timeout | undefined;
  const started = Date.now();
  const end = () => {
    clearTimeout(timer);
    eventStreams.delete(end);
    if (!res.writableEnded) res.end();
  };
  eventStreams.add(end);
  res.on('close', end);
  const tick = async () => {
    try {
      const order = await readOrder(id);
      const status = order?.status ?? 'pending';
      if (status !== last) {
        last = status;
        res.write(
          sseEvent('status', { orderId: id, status, rejectionReason: order?.rejectionReason ?? null }),
        );
      }
      if (order) return end();
      if (Date.now() - started > 30_000) {
        res.write(sseEvent('timeout', { orderId: id, afterSeconds: 30 }));
        return end();
      }
      timer = setTimeout(tick, 200);
    } catch (error) {
      log('order event stream failed', { orderId: id, error: (error as Error).message });
      end();
    }
  };
  timer = setTimeout(tick, 0);
}

/**
 * GraphQL (graphql.ts): the same reads and writes as REST, through the same functions. placeOrder
 * takes the order exactly as POST /orders does (the total is worked out from the lines here, since
 * a GraphQL client should not have to send a number the server can compute).
 */
const graphQl = createGraphQl({
  readProduct,
  listProducts,
  readOrder: async (id) => readOrder(id),
  setStock: async (sku, stock) => {
    const current = await readProduct(sku);
    if (!current) return undefined;
    const written = await writeProduct({ ...current, stock });
    return written.kind === 'written' ? written.product : undefined;
  },
  placeOrder: async (input) => {
    if (!ready) throw new GraphQLError('not ready', { extensions: { code: 'UNAVAILABLE' } });
    const lines = (input as { lines?: { quantity: number; unitPriceCents: number }[] }).lines ?? [];
    const totalCents = lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0);
    const parsed = placedOrder.safeParse({ ...(input as object), totalCents });
    if (!parsed.success)
      throw new GraphQLError(issues(parsed.error), { extensions: { code: 'BAD_USER_INPUT' } });
    try {
      await publish(TOPICS.placed, parsed.data.id, parsed.data);
    } catch (error) {
      if (!isTransient(error)) throw error;
      throw new GraphQLError('orders are paused, try again shortly', { extensions: { code: 'UNAVAILABLE' } });
    }
    pending.add(parsed.data.id);
    return { orderId: parsed.data.id, status: 'accepted' };
  },
  authorize,
});

async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  // The URL as the client sent it, /v1 included: what a signature or a Digest response was made over.
  const sentUrl = req.url ?? '/';
  try {
    // /livez: the process answers, so a restart would not help. /readyz (and /health, kept for the
    // compose health check): it can take orders, so traffic may be sent to it.
    if (req.url === '/livez') return json(res, 200, { live: true });
    if (req.url === '/health' || req.url === '/readyz') return json(res, ready ? 200 : 503, { ready });

    const version = resolveVersion(req.url ?? '/', req.headers['api-version']);
    if (!version.ok) return fail(req, res, 400, version.error);
    req.url = version.path;
    res.setHeader('api-version', version.version);

    // A quota per named client (x-client-id), as a gateway counts per API key.
    const client = clientIdFrom(req.headers['x-client-id']);
    if (client) {
      const quota = rateLimiter.take(client);
      for (const [name, value] of Object.entries(rateLimiter.headers(quota))) res.setHeader(name, value);
      if (!quota.allowed)
        return fail(req, res, 429, 'too many requests from this client; wait and try again', {
          'retry-after': String(quota.resetSeconds),
        });
    }

    if (req.method === 'GET' && req.url === '/openapi.json')
      return json(res, 200, openApiDocument({ auth: authConfig }));

    // HTTP front door for orders (used by the load tests): checked against the same contract as the
    // Kafka path, then published to orders.placed. 202: accepted, the outcome follows asynchronously
    // (GET /orders/:id, or orders.confirmed / orders.rejected). An invalid order is refused here
    // with 400 instead of travelling to the dead-letter topic.
    if (req.method === 'GET' && req.url === '/graphql/schema') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end(SDL);
      return;
    }
    if (req.method === 'POST' && req.url === '/graphql') {
      const answer = await graphQl.http((await readJson(req)) as GraphQlRequest, req.headers.authorization);
      return json(res, answer.status, answer.body);
    }
    if (req.method === 'POST' && req.url === '/orders') {
      if (!ready) return fail(req, res, 503, 'not ready');
      const parsed = placedOrder.safeParse(await readJson(req));
      if (!parsed.success) return fail(req, res, 400, issues(parsed.error));
      try {
        await publish(TOPICS.placed, parsed.data.id, parsed.data);
      } catch (error) {
        // Kafka unreachable: the order was not taken, and the caller is told so and may try again.
        // Never 202 for an order that is not on the topic: that would be an order lost.
        if (!isTransient(error)) throw error;
        log('order not accepted: kafka unavailable', { error: (error as Error).message });
        return fail(req, res, 503, 'orders are paused, try again shortly', { 'retry-after': '5' });
      }
      pending.add(parsed.data.id);
      // Where to ask how it went, and how soon (RFC 9110 §15.3.3): the status resource below.
      return json(res, 202, { orderId: parsed.data.id, status: 'accepted' } satisfies OrderAccepted, {
        location: `/orders/${parsed.data.id}/status`,
        'retry-after': '1',
      });
    }

    // Catalogue upkeep: create a product or replace its name, price and stock. Product writes need
    // the catalog-admin role when auth is on. A write may name what it expects (optimistic locking):
    // If-Match: "<etag from GET>" replaces only the version that was read; If-None-Match: * only creates.
    const product = /^\/products\/([A-Za-z0-9._-]{1,64})$/.exec(req.url ?? '');
    if (req.method === 'GET' && product) {
      const found = await readProduct(product[1]!);
      return found ? cached(req, res, found) : fail(req, res, 404, 'product not found');
    }
    if (req.method === 'PUT' && product) {
      if (await deniedAdmin(req, res)) return;
      const parsed = productUpsert.safeParse(await readJson(req));
      if (!parsed.success) return fail(req, res, 400, issues(parsed.error));
      const row: ProductRow = { sku: product[1]!, ...parsed.data };
      const ifMatch = req.headers['if-match'];
      const ifNoneMatch = req.headers['if-none-match'];
      if (ifNoneMatch !== undefined && ifNoneMatch.trim() !== '*')
        return fail(req, res, 400, 'on a write, If-None-Match may only be *');
      const written = await writeProduct(row, {
        ...(ifMatch
          ? { ifMatch: (current) => matchesIfMatch(ifMatch, current && productEtag(current)) }
          : {}),
        ...(ifNoneMatch ? { createOnly: true } : {}),
      });
      if (written.kind === 'precondition-failed') return fail(req, res, 412, written.reason);
      return json(res, written.created ? 201 : 200, written.product satisfies ProductView, {
        etag: productEtag(written.product),
      });
    }

    // Many products at once: multipart/form-data with a CSV file in the field `file` (header line
    // sku,name,priceCents,stock). Lines that fail the product rules are refused by line number; the
    // rest are written in one transaction.
    if (req.method === 'POST' && req.url === '/products/import') {
      if (await deniedAdmin(req, res)) return;
      const type = req.headers['content-type'] ?? '';
      if (!type.startsWith('multipart/form-data'))
        return fail(req, res, 415, 'send the CSV as multipart/form-data, in a field named file');
      const body = await readBody(req, MAX_UPLOAD_BYTES);
      let file: FormDataEntryValue | null;
      try {
        // The platform's own multipart parser (undici), so no dependency for it.
        file = (
          await new Response(new Uint8Array(body), { headers: { 'content-type': type } }).formData()
        ).get('file');
      } catch {
        return fail(req, res, 400, 'the body is not valid multipart/form-data');
      }
      if (!file || typeof file === 'string') return fail(req, res, 400, 'no file in the field named file');
      const csv = parseProductCsv(await file.text(), ({ name, priceCents, stock, sku }) => {
        if (!/^[A-Za-z0-9._-]{1,64}$/.test(sku))
          return 'sku must be 1-64 letters, digits, dots, dashes or underscores';
        const checked = productUpsert.safeParse({ name, priceCents, stock });
        return checked.success ? undefined : issues(checked.error);
      });
      if (!csv.ok) return fail(req, res, 400, csv.error);
      const counts = await importProducts(csv.products);
      return json(res, 200, { ...counts, refused: csv.refused });
    }

    // Webhooks for order decisions (webhooks.ts), registered by a catalog admin.
    // Each webhook belongs to the client that registered it; another client cannot remove it.
    if (req.method === 'POST' && req.url === '/webhooks') {
      const caller = await admin(req, res);
      if (!caller) return;
      const registered = webhooks.register(await readJson(req), caller.subject);
      if (!registered.ok) return fail(req, res, registered.status, registered.error);
      const { subscription } = registered;
      return json(res, 201, subscription, { location: `/webhooks/${subscription.id}` });
    }
    const hook = /^\/webhooks\/([0-9a-f-]{36})$/i.exec(req.url ?? '');
    if (req.method === 'DELETE' && hook) {
      const caller = await admin(req, res);
      if (!caller) return;
      if (!webhooks.remove(hook[1]!, caller.subject)) return fail(req, res, 404, 'webhook not found');
      return void res.writeHead(204, SECURITY_HEADERS).end();
    }

    // A customer's orders, newest first, a page at a time: ?limit=1..100 (20) and ?after=<next>.
    const customer = /^\/customers\/([0-9a-f-]{36})\/orders(?:\?(.*))?$/i.exec(req.url ?? '');
    if (req.method === 'GET' && customer) {
      const query = parseOrderListQuery(new URLSearchParams(customer[2] ?? ''));
      if (!query.ok) return fail(req, res, 400, query.error);
      const after = query.after ? decodeCursor(query.after) : undefined;
      if (query.after && !after) return fail(req, res, 400, 'after is not a cursor from this service');
      // A cursor runs one way: following it with the other sort would skip or repeat orders.
      if (after && after.oldestFirst !== query.oldestFirst)
        return fail(req, res, 400, 'after is a cursor for the other sort order');
      const page = await listCustomerOrders(customer[1]!, query.limit, after, {
        ...(query.status ? { status: query.status } : {}),
        oldestFirst: query.oldestFirst,
      });
      const link = nextLink(`/customers/${customer[1]}/orders`, {
        limit: String(query.limit),
        status: query.status,
        sort: query.oldestFirst ? 'createdAt' : undefined,
        after: page.next,
      });
      return cached(req, res, page, link ? { link } : {});
    }

    // CPU profile of the next N seconds (1 to 120), as a .cpuprofile: for the flame graph a load run
    // takes (pnpm perf:load <profile> --flame). Only when DEBUG_PROFILING=true: the local stack
    // sets it; never in a deployment anyone else can reach.
    const prof = /^\/debug\/cpu-profile\?seconds=(\d{1,3})$/.exec(req.url ?? '');
    if (req.method === 'POST' && prof && process.env.DEBUG_PROFILING === 'true') {
      const seconds = Number(prof[1]);
      if (seconds < 1 || seconds > 120) return fail(req, res, 400, 'seconds must be 1 to 120');
      return json(res, 200, await cpuProfile(seconds));
    }

    const events = /^\/orders\/([0-9a-f-]{36})\/events$/i.exec(req.url ?? '');
    if (req.method === 'GET' && events) return streamOrderEvents(res, events[1]!);

    // The status of an order accepted with 202: pending while it is being decided (poll again after
    // Retry-After), then 303 See Other to the order itself.
    const statusOf = /^\/orders\/([0-9a-f-]{36})\/status$/i.exec(req.url ?? '');
    if (req.method === 'GET' && statusOf) {
      const id = statusOf[1]!;
      if (await readOrder(id)) {
        pending.done(id);
        return void res.writeHead(303, { location: `/orders/${id}`, ...SECURITY_HEADERS }).end();
      }
      if (pending.has(id)) return json(res, 200, { orderId: id, status: 'pending' }, { 'retry-after': '1' });
      return fail(req, res, 404, 'no order with that id was accepted here');
    }

    // Partners (partner.ts): stock read with an API key, updated with a signed request, or read by
    // an older system with HTTP Digest. Each refusal says exactly why, with its challenge header.
    const refused = (refusal: Refusal) => fail(req, res, refusal.status, refusal.error, refusal.headers);
    const partnerStock = /^\/partner\/stock\/([A-Za-z0-9._-]{1,64})(?:\?(.*))?$/.exec(req.url ?? '');
    if (req.method === 'GET' && partnerStock) {
      const checked = checkApiKey(
        partner,
        keyQuotas,
        {
          header: req.headers['x-api-key'],
          query: new URLSearchParams(partnerStock[2] ?? '').get('api_key'),
          cookie: req.headers.cookie,
        },
        Date.now(),
      );
      if (!checked.ok) return refused(checked);
      return stockOf(req, res, partnerStock[1]!, checked.headers);
    }
    if (req.method === 'PUT' && partnerStock) {
      const body = await readBody(req);
      const checked = checkSignature(
        partner,
        signatureNonces,
        { method: 'PUT', url: sentUrl, headers: req.headers, body },
        Date.now(),
      );
      if (!checked.ok) return refused(checked);
      let parsed: unknown;
      try {
        parsed = JSON.parse(body.toString('utf8'));
      } catch {
        return fail(req, res, 400, 'the body is not JSON');
      }
      const update = stockUpdate.safeParse(parsed);
      if (!update.success) return fail(req, res, 400, issues(update.error));
      const current = await readProduct(partnerStock[1]!);
      if (!current) return fail(req, res, 404, 'product not found');
      const written = await writeProduct({ ...current, stock: update.data.stock });
      if (written.kind === 'precondition-failed') return fail(req, res, 412, written.reason);
      return json(res, 200, { sku: written.product.sku, stock: written.product.stock });
    }
    const mtlsStock = /^\/partner\/mtls\/stock\/([A-Za-z0-9._-]{1,64})$/.exec(req.url ?? '');
    if (req.method === 'GET' && mtlsStock) {
      const checked = checkClientCertificate(partner, req.headers);
      if (!checked.ok) return refused(checked);
      const found = await readProduct(mtlsStock[1]!);
      if (!found) return fail(req, res, 404, 'product not found');
      return json(
        res,
        200,
        { sku: found.sku, stock: found.stock, client: checked.client },
        { 'cache-control': 'no-store' },
      );
    }
    const legacyStock = /^\/partner\/legacy\/stock\/([A-Za-z0-9._-]{1,64})$/.exec(req.url ?? '');
    if (req.method === 'GET' && legacyStock) {
      const checked = checkDigest(
        partner,
        digestCounts,
        { method: 'GET', url: sentUrl, authorization: req.headers.authorization },
        Date.now(),
      );
      if (!checked.ok) return refused(checked);
      return stockOf(req, res, legacyStock[1]!);
    }

    const match = /^\/orders\/([0-9a-f-]{36})$/i.exec(req.url ?? '');
    if (req.method === 'GET' && match) {
      const order = await readOrder(match[1]!);
      return order ? cached(req, res, order) : fail(req, res, 404, 'order not found');
    }
    return fail(req, res, 404, 'not found');
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status) return fail(req, res, status, (error as Error).message); // ours, e.g. 413
    // A dependency that is down for a while (Postgres restarting) is not a fault of this request:
    // 503 with Retry-After tells the caller to come back, where a 500 says something is broken.
    if (isTransient(error)) {
      log('dependency unavailable', { method: req.method, url: req.url, error: (error as Error).message });
      return fail(req, res, 503, 'temporarily unavailable, try again shortly', { 'retry-after': '5' });
    }
    // Anything else is a fault: log it with the trace id, and tell the caller nothing about the internals.
    log('request failed', { method: req.method, url: req.url, error: (error as Error).message });
    return fail(req, res, 500, 'internal error');
  }
}

async function start(): Promise<void> {
  await mongo.connect();
  await migrate();
  // Create only the topics that are missing: creating an existing topic is an error.
  const admin = new Admin(kafka);
  const existing = new Set(await admin.listTopics());
  const missing = Object.values(TOPICS).filter((topic) => !existing.has(topic));
  if (missing.length > 0) await admin.createTopics({ topics: missing, partitions: 3, replicas: 1 });
  await admin.close();
  // A new group starts from the earliest offset; after that it resumes from its committed offset.
  // Offsets are committed by hand, after an order is handled: committing on read (autocommit) could
  // skip orders that were read but not yet handled when the service stopped.
  stream = await consumer.consume({
    topics: [TOPICS.placed],
    mode: 'committed',
    fallbackMode: 'earliest',
    autocommit: false,
  });
  void (async () => {
    for await (const message of stream!) await workers.push(message);
  })().catch((error: unknown) => {
    log('consumer stopped', { error: (error as Error).message });
    process.exit(1);
  });
  // Once the topics exist: rows left by a stopped run go out now, before new orders.
  relay.start();
  relay.kick();
  ready = true;
  log('order service ready', {
    port: config.port,
    metricsPort: config.metricsPort,
    parallelPartitions: config.parallelPartitions,
  });
}

type PlacedMessage = Message<string, string, string, string>;
let stream: MessagesStream<string, string, string, string> | undefined;

/**
 * Commits at most once a second per partition, after the message is handled: a commit is a round
 * trip to Kafka, and committing an offset also covers every earlier one in that partition. The last
 * handled message of each partition is committed by the trailing commit below, and again on shutdown.
 * At-least-once: after a crash up to a second of orders is handled again, which saveOrder's duplicate check makes harmless.
 */
const lastHandled = new Map<number, PlacedMessage>();
const lastCommitAt = new Map<number, number>();
const lastCommitted = new Map<number, PlacedMessage>();
const commitHandled = async () => {
  await Promise.allSettled([...lastHandled.values()].map((message) => message.commit()));
};

/**
 * The trailing commit. The throttle above skips the commit of a message that came less than a second
 * after the last one, so without this the end of a burst stayed uncommitted until the next order
 * arrived: consumer lag never came back to 0 while the service was idle, and a crash would have
 * handled the whole tail again (found by tests/kafka/consumer-lag.spec.ts).
 */
const trailingCommits = setInterval(() => {
  for (const [partition, message] of lastHandled) {
    if (lastCommitted.get(partition) === message) continue;
    if (Date.now() - (lastCommitAt.get(partition) ?? 0) < 1000) continue;
    lastCommitAt.set(partition, Date.now());
    lastCommitted.set(partition, message);
    Promise.resolve(message.commit()).catch((error: unknown) =>
      log('offset commit failed; the next one covers it', { partition, error: (error as Error).message }),
    );
  }
}, 1000);
trailingCommits.unref();

const workers = new PartitionWorkers<PlacedMessage>(
  async (message) => {
    await retryTransient(
      () =>
        inMessageSpan(
          `${message.topic} process`,
          message.headers,
          {
            'messaging.system': 'kafka',
            'messaging.destination.name': message.topic,
            'messaging.destination.partition.id': String(message.partition),
            'messaging.kafka.offset': String(message.offset),
          },
          () =>
            withRequestContext(
              {
                requestId:
                  message.headers?.get('x-request-id') ?? `kafka-${message.partition}-${message.offset}`,
                callerTraceId: traceIdFrom(message.headers?.get('traceparent')),
              },
              () => handle(message.value ?? undefined, message.key || undefined),
            ),
        ),
      {
        // Postgres, MongoDB or Kafka gone for a while: keep this message (its offset is not committed)
        // and try again, instead of ending the process. Saving is idempotent, so a retry after a
        // partial write is safe.
        maxMs: config.dependencyRetryMs,
        onRetry: (error, attempt, pauseMs) => {
          handlingRetries.add(1);
          log('dependency unavailable; retrying order', {
            error: (error as Error).message,
            attempt,
            pauseMs,
            partition: message.partition,
            offset: String(message.offset),
          });
        },
      },
    );
    lastHandled.set(message.partition, message);
    if (Date.now() - (lastCommitAt.get(message.partition) ?? 0) >= 1000) {
      lastCommitAt.set(message.partition, Date.now());
      lastCommitted.set(message.partition, message);
      await message.commit();
    }
  },
  {
    queueOf: config.parallelPartitions ? undefined : () => 0,
    onError: (error, message) => {
      log('order handling failed; stopping', {
        error: (error as Error).message,
        partition: message.partition,
        offset: String(message.offset),
      });
      process.exit(1);
    },
  },
);

/**
 * WebSocket GET /orders/{id}/updates: "pending" at once, then "confirmed" or "rejected" as soon as
 * the order is decided, then the socket closes (1000). Like gRPC WatchOrder, for clients that cannot
 * speak gRPC (a browser). Closes with 4408 after 30 s undecided; 4404 for an id that is not a UUID.
 */
const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });

// GraphQL subscriptions (graphql-transport-ws). The bearer token comes in the connection's init
// payload ({ authorization: 'Bearer …' }), since a browser cannot set headers on a WebSocket. Each
// subscription is validated with the same depth and cost limits as HTTP.
const graphQlSockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
useGraphQlWs(
  {
    schema: graphQl.schema,
    context: (ctx) =>
      graphQl.context((ctx.connectionParams?.authorization as string | undefined) ?? undefined),
    onSubscribe: (_ctx, _id, payload) => {
      const prepared = graphQl.prepare(
        payload.query,
        payload.variables ?? {},
        payload.operationName ?? undefined,
      );
      if (prepared.errors) return prepared.errors;
      return undefined;
    },
  },
  graphQlSockets,
);

server.on('upgrade', (req, socket, head) => {
  if (req.url === '/graphql') {
    graphQlSockets.handleUpgrade(req, socket, head, (ws) => graphQlSockets.emit('connection', ws, req));
    return;
  }
  const id = /^\/orders\/([0-9a-f-]{36})\/updates$/i.exec(req.url ?? '')?.[1];
  sockets.handleUpgrade(req, socket, head, (ws) => {
    if (!id) return ws.close(4404, 'no such order stream');
    let last = '';
    const started = Date.now();
    const tick = async () => {
      try {
        const order = await readOrder(id);
        const status = order?.status ?? 'pending';
        if (status !== last) {
          last = status;
          ws.send(JSON.stringify({ orderId: id, status, rejectionReason: order?.rejectionReason ?? null }));
        }
        if (order) return ws.close(1000, 'decided');
        if (Date.now() - started > 30_000) return ws.close(4408, 'not decided within 30 s');
        timer = setTimeout(tick, 200);
      } catch (error) {
        log('order stream failed', { orderId: id, error: (error as Error).message });
        ws.close(1011, 'internal error');
      }
    };
    let timer = setTimeout(tick, 0);
    ws.on('close', () => clearTimeout(timer));
  });
});

observeRuntime(pool);
const drainHttp = trackConnections(server);
keepIdleConnections(server);
server.listen(config.port);
let stopGrpc: (() => Promise<void>) | undefined;
startGrpc(config.grpcPort, {
  isReady: () => ready,
  place: (order) => publish(TOPICS.placed, order.id, order).then(() => undefined),
  read: readOrder,
  log,
}).then(
  (stop) => (stopGrpc = stop),
  (error: unknown) => {
    log('grpc start-up failed', { error: (error as Error).message });
    process.exit(1);
  },
);
start().catch((error: unknown) => {
  log('start-up failed', { error: (error as Error).message });
  process.exit(1);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    ready = false;
    // HTTP first: stop taking requests and let the ones in flight finish, because they may still
    // publish to Kafka. Streams that would stay open until an order is decided are ended now.
    for (const end of eventStreams) end();
    for (const ws of sockets.clients) ws.close(1001, 'shutting down');
    await drainHttp(config.shutdownGraceMs);
    // Stop reading, finish what is queued, commit it, then let go of the group.
    await stream?.close().catch(() => undefined);
    clearInterval(trailingCommits);
    await workers.drain();
    await commitHandled();
    // Rows the relay has not sent stay in the outbox; the next start (or another replica) sends them.
    await relay.stop();
    await consumer.close(true).catch(() => undefined);
    await producer.close().catch(() => undefined);
    await notifier.close();
    await stopGrpc?.();
    await Promise.allSettled([pool.end(), mongo.close(), shutdownMetrics(), shutdownTracing()]);
    process.exit(0);
  });
}
