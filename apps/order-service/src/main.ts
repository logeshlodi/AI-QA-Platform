// First: tracing patches pg and mongodb as they load.
import { currentTraceId, inMessageSpan, shutdownTracing, traceHeaders } from './tracing';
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
import { authConfigFromEnv, challenge, createAuthorizer } from './auth';
import { placedOrder, productUpsert } from './contract';
import { confirmedEvent, deadLetterEvent, rejectedEvent } from './events';
import {
  decodeCursor,
  listCustomerOrders,
  migrate,
  mongo,
  pool,
  readOrder,
  recordAudit,
  saveOrder,
} from './db';
import {
  handlingRetries,
  observeRuntime,
  ordersProcessed,
  processingSeconds,
  shutdownMetrics,
} from './metrics';
import { isTransient, retryTransient } from './resilience';
import { PartitionWorkers } from './partitions';
import { startGrpc } from './grpc';
import { rabbitNotifier, ROUTING_KEYS, silentNotifier } from './notifications';
import {
  callerTraceId,
  currentRequestId,
  requestIdFrom,
  requestIdHeader,
  traceIdFrom,
  withRequestContext,
} from './correlation';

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

// One JSON object per line. traceId lets Grafana jump from a log line to its trace (the service's own
// trace when tracing is on, else the caller's from traceparent); requestId finds every line of one test.
const log = (message: string, extra: Record<string, unknown> = {}) =>
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      message,
      requestId: currentRequestId(),
      traceId: currentTraceId() ?? callerTraceId(),
      ...extra,
    }),
  );

// Trace context and the request id travel together on every message the service publishes.
const messageHeaders = () => ({ ...traceHeaders(), ...requestIdHeader() });

// The current trace travels with the message, so the consumer's work joins the same trace.
const publish = (topic: string, key: string, value: unknown) =>
  producer.send({ messages: [{ topic, key, value: JSON.stringify(value), headers: messageHeaders() }] });

/** One message from orders.placed, start to finish. */
async function handle(raw: string | undefined, key: string | undefined): Promise<void> {
  const started = performance.now();
  let json: unknown;
  try {
    json = JSON.parse(raw ?? '');
  } catch {
    json = undefined;
  }
  const parsed = placedOrder.safeParse(json);
  if (!parsed.success) {
    const reason = json === undefined ? 'not JSON' : parsed.error.issues.map((i) => i.message).join('; ');
    const event = deadLetterEvent(reason, raw);
    await publish(TOPICS.deadLetter, key ?? 'unknown', event);
    await notifier.publish(ROUTING_KEYS.deadLettered, key ?? 'unknown', event, messageHeaders());
    ordersProcessed.add(1, { outcome: 'invalid' });
    log('order rejected to DLQ', { key, reason });
    return;
  }
  const order = parsed.data;
  await recordAudit({ orderId: order.id, event: 'received' });
  const outcome = await saveOrder(order);
  ordersProcessed.add(1, { outcome: outcome.kind });
  if (outcome.kind === 'duplicate') {
    log('duplicate order ignored', { orderId: order.id });
    return;
  }
  if (outcome.kind === 'confirmed') {
    await recordAudit({ orderId: order.id, event: 'confirmed' });
    const event = confirmedEvent(order);
    await publish(TOPICS.confirmed, order.id, event);
    await notifier.publish(ROUTING_KEYS.confirmed, order.id, event, messageHeaders());
  } else {
    await recordAudit({ orderId: order.id, event: 'rejected', detail: outcome.reason });
    const event = rejectedEvent(order, outcome.reason);
    await publish(TOPICS.rejected, order.id, event);
    await notifier.publish(ROUTING_KEYS.rejected, order.id, event, messageHeaders());
  }
  processingSeconds.record((performance.now() - started) / 1000, { outcome: outcome.kind });
  log(`order ${outcome.kind}`, { orderId: order.id });
}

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

const MAX_BODY_BYTES = 64 * 1024;

/** Reads a JSON body. Returns undefined for a body that is not JSON; rejects one that is too large. */
async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('request body too large'), { status: 413 });
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined;
  }
}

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
  if (req.url === '/health') return void route(req, res);
  const requestId = requestIdFrom(req.headers['x-request-id']);
  res.setHeader('x-request-id', requestId);
  const started = performance.now();
  res.on('finish', () =>
    withRequestContext({ requestId, callerTraceId: traceIdFrom(req.headers.traceparent) }, () =>
      log('http request', {
        method: req.method,
        path: (req.url ?? '').split('?')[0],
        status: res.statusCode,
        ms: Math.round(performance.now() - started),
      }),
    ),
  );
  void withRequestContext({ requestId, callerTraceId: traceIdFrom(req.headers.traceparent) }, () =>
    route(req, res),
  );
});

async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  try {
    if (req.url === '/health') return json(res, ready ? 200 : 503, { ready });
    if (req.method === 'GET' && req.url === '/openapi.json')
      return json(res, 200, openApiDocument({ auth: authConfig }));

    // HTTP front door for orders (used by the load tests): checked against the same contract as the
    // Kafka path, then published to orders.placed. 202: accepted, the outcome follows asynchronously
    // (GET /orders/:id, or orders.confirmed / orders.rejected). An invalid order is refused here
    // with 400 instead of travelling to the dead-letter topic.
    if (req.method === 'POST' && req.url === '/orders') {
      if (!ready) return json(res, 503, { error: 'not ready' });
      const parsed = placedOrder.safeParse(await readJson(req));
      if (!parsed.success) return json(res, 400, { error: issues(parsed.error) });
      try {
        await publish(TOPICS.placed, parsed.data.id, parsed.data);
      } catch (error) {
        // Kafka unreachable: the order was not taken, and the caller is told so and may try again.
        // Never 202 for an order that is not on the topic: that would be an order lost.
        if (!isTransient(error)) throw error;
        log('order not accepted: kafka unavailable', { error: (error as Error).message });
        return json(res, 503, { error: 'orders are paused, try again shortly' }, { 'retry-after': '5' });
      }
      return json(res, 202, { orderId: parsed.data.id, status: 'accepted' } satisfies OrderAccepted);
    }

    // Catalogue upkeep: create a product or replace its name, price and stock. A demo service with no
    // authentication; a real one would put this behind an admin role.
    const product = /^\/products\/([A-Za-z0-9._-]{1,64})$/.exec(req.url ?? '');
    if (req.method === 'PUT' && product) {
      if (authorize) {
        const decision = await authorize(req.headers.authorization, 'catalog-admin');
        if (!decision.ok) {
          return json(
            res,
            decision.status,
            { error: decision.description },
            { 'www-authenticate': challenge(decision) },
          );
        }
      }
      const parsed = productUpsert.safeParse(await readJson(req));
      if (!parsed.success) return json(res, 400, { error: issues(parsed.error) });
      const { name, priceCents, stock } = parsed.data;
      const sku = product[1]!; // the pattern's only group, so always present
      const saved = await pool.query(
        `INSERT INTO products (sku, name, price_cents, stock) VALUES ($1, $2, $3, $4)
         ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, price_cents = EXCLUDED.price_cents, stock = EXCLUDED.stock
         RETURNING (xmax = 0) AS created`,
        [sku, name, priceCents, stock],
      );
      return json(res, saved.rows[0].created ? 201 : 200, {
        sku,
        name,
        priceCents,
        stock,
      } satisfies ProductView);
    }

    // A customer's orders, newest first, a page at a time: ?limit=1..100 (20) and ?after=<next>.
    const customer = /^\/customers\/([0-9a-f-]{36})\/orders(?:\?(.*))?$/i.exec(req.url ?? '');
    if (req.method === 'GET' && customer) {
      const query = new URLSearchParams(customer[2] ?? '');
      const limit = Number(query.get('limit') ?? 20);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100)
        return json(res, 400, { error: 'limit must be a whole number from 1 to 100' });
      const afterParam = query.get('after');
      const after = afterParam ? decodeCursor(afterParam) : undefined;
      if (afterParam && !after) return json(res, 400, { error: 'after is not a cursor from this service' });
      return json(res, 200, await listCustomerOrders(customer[1]!, limit, after));
    }

    // CPU profile of the next N seconds (1 to 120), as a .cpuprofile: for the flame graph a load run
    // takes (pnpm perf:load <profile> --flame). Only when DEBUG_PROFILING=true: the local stack
    // sets it; never in a deployment anyone else can reach.
    const prof = /^\/debug\/cpu-profile\?seconds=(\d{1,3})$/.exec(req.url ?? '');
    if (req.method === 'POST' && prof && process.env.DEBUG_PROFILING === 'true') {
      const seconds = Number(prof[1]);
      if (seconds < 1 || seconds > 120) return json(res, 400, { error: 'seconds must be 1 to 120' });
      return json(res, 200, await cpuProfile(seconds));
    }

    const match = /^\/orders\/([0-9a-f-]{36})$/i.exec(req.url ?? '');
    if (req.method === 'GET' && match) {
      const order = await readOrder(match[1]!);
      return order ? json(res, 200, order) : json(res, 404, { error: 'order not found' });
    }
    return json(res, 404, { error: 'not found' });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status) return json(res, status, { error: (error as Error).message }); // ours, e.g. 413
    // A dependency that is down for a while (Postgres restarting) is not a fault of this request:
    // 503 with Retry-After tells the caller to come back, where a 500 says something is broken.
    if (isTransient(error)) {
      log('dependency unavailable', { method: req.method, url: req.url, error: (error as Error).message });
      return json(res, 503, { error: 'temporarily unavailable, try again shortly' }, { 'retry-after': '5' });
    }
    // Anything else is a fault: log it with the trace id, and tell the caller nothing about the internals.
    log('request failed', { method: req.method, url: req.url, error: (error as Error).message });
    return json(res, 500, { error: 'internal error' });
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
 * handled message of each partition is committed again on shutdown. At-least-once: after a crash up
 * to a second of orders is handled again, which saveOrder's duplicate check makes harmless.
 */
const lastHandled = new Map<number, PlacedMessage>();
const lastCommitAt = new Map<number, number>();
const commitHandled = async () => {
  await Promise.allSettled([...lastHandled.values()].map((message) => message.commit()));
};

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
server.on('upgrade', (req, socket, head) => {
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
    // Stop reading, finish what is queued, commit it, then let go of the group.
    await stream?.close().catch(() => undefined);
    await workers.drain();
    await commitHandled();
    await consumer.close(true).catch(() => undefined);
    await producer.close().catch(() => undefined);
    await notifier.close();
    await stopGrpc?.();
    await Promise.allSettled([pool.end(), mongo.close(), shutdownMetrics(), shutdownTracing()]);
    server.close(() => process.exit(0));
  });
}
