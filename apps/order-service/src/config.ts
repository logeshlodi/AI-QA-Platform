// The order service's configuration, read once from the environment: ports, databases, Kafka,
// RabbitMQ, rate limits and shutdown.
export const config = {
  port: Number(process.env.PORT ?? 8080),
  metricsPort: Number(process.env.METRICS_PORT ?? 9464),
  /** The gRPC API (proto/orders.proto). */
  grpcPort: Number(process.env.GRPC_PORT ?? 50051),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://aiqa:aiqa@localhost:5432/shop',
  /** Postgres connections the service may hold. The bottleneck board shows how many are busy. */
  pgPoolMax: Number(process.env.PG_POOL_MAX ?? 10),
  /** How long a message is retried while Postgres, MongoDB or Kafka is unreachable (resilience.ts). */
  dependencyRetryMs: Number(process.env.DEPENDENCY_RETRY_MS ?? 300_000),
  mongoUrl: process.env.MONGO_URL ?? 'mongodb://localhost:27017',
  mongoDb: process.env.MONGO_DB ?? 'shop',
  kafkaBrokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(','),
  /**
   * Handle the partitions of orders.placed in parallel (one message at a time within each).
   * PARALLEL_PARTITIONS=false brings back one message at a time overall, to compare the two.
   */
  parallelPartitions: process.env.PARALLEL_PARTITIONS !== 'false',
  /** Order outcomes are also fanned out on RabbitMQ when this is set (notifications.ts). */
  rabbitmqUrl: process.env.RABBITMQ_URL || undefined,
  /**
   * Requests a client may make per window when it names itself with x-client-id (http-behaviour.ts).
   * Anonymous callers, the load tests among them, are not counted.
   */
  rateLimit: Number(process.env.RATE_LIMIT ?? 60),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000),
  /**
   * Hosts a webhook may be delivered to, comma-separated (webhooks.ts). Empty turns webhooks off: a
   * service that calls any URL it is given can be pointed at its own network (SSRF).
   */
  webhookAllowedHosts: (process.env.WEBHOOK_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
  /** How long in-flight HTTP requests may take to finish on SIGTERM before their sockets are closed. */
  shutdownGraceMs: Number(process.env.SHUTDOWN_GRACE_MS ?? 5_000),
};

/** Topic names are the contract with the outside world: tests and other services use these. */
export const TOPICS = {
  placed: 'orders.placed',
  confirmed: 'orders.confirmed',
  rejected: 'orders.rejected',
  deadLetter: 'orders.dlq',
} as const;
