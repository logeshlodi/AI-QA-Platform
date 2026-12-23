import path from 'node:path';
/**
 * Where the stack is. Defaults are the ports `pnpm stack:up` publishes on localhost; inside the
 * compose network the data-tests container overrides them with service names.
 */
export const stack = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://aiqa:aiqa@localhost:5432/shop',
  /** The knowledge index's pgvector database (rag-db); "none" where it is not deployed. */
  ragDatabaseUrl: process.env.RAG_TEST_DATABASE_URL ?? 'postgres://aiqa:aiqa@localhost:5433/rag',
  mongoUrl: process.env.MONGO_URL ?? 'mongodb://localhost:27017',
  mongoDb: process.env.MONGO_DB ?? 'shop',
  kafkaBrokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(','),
  rabbitmqUrl: process.env.RABBITMQ_URL ?? 'amqp://guest:guest@localhost:5672',
  serviceUrl: process.env.ORDER_SERVICE_URL ?? 'http://localhost:8088',
  /** The order service's gRPC API (host:port, no scheme). */
  grpcAddress: process.env.ORDER_GRPC_ADDRESS ?? 'localhost:50051',
  metricsUrl: process.env.ORDER_METRICS_URL ?? 'http://localhost:9464/metrics',
  /** The TLS edge in front of the order service (infrastructure/docker/edge/Caddyfile). */
  edgeHttpsUrl: process.env.EDGE_HTTPS_URL ?? 'https://localhost:8443',
  /** Plain HTTP on the edge: it only redirects to HTTPS. */
  edgeHttpUrl: process.env.EDGE_HTTP_URL ?? 'http://localhost:8089',
  /** False where no TLS edge is deployed (the Kubernetes chart sets EDGE_HTTPS_URL to "none"). */
  hasEdge: process.env.EDGE_HTTPS_URL !== 'none',
  /** The edge's mutual TLS address: a client certificate from the partner CA is required there. */
  edgeMtlsUrl: process.env.EDGE_MTLS_URL ?? 'https://localhost:8444',
  /** Where the stack wrote its dev-only client certificates (infrastructure/docker/mtls/make-certs.sh). */
  mtlsDir:
    process.env.MTLS_DIR ??
    path.resolve(__dirname, '..', '..', '..', 'infrastructure', 'docker', 'mtls', 'out'),
  /** Keycloak's token endpoint for the local test realm (client credentials). */
  tokenUrl: process.env.AUTH_TOKEN_URL ?? 'http://localhost:8180/realms/aiqa/protocol/openid-connect/token',
  /**
   * The host name the order service can reach this test run on, for webhook deliveries. Set in the
   * data-tests container (its compose service name) and in CI, where the suites run on the machine
   * itself (host.docker.internal). Unset, the webhook specs skip: a firewall may block the call back.
   */
  webhookHost: process.env.AIQA_WEBHOOK_HOST || undefined,
  /**
   * The stack's helpers for faults and observability. Each defaults to the port `pnpm stack:up`
   * publishes; "none" (the Kubernetes chart, which deploys none of them) makes their specs skip.
   */
  wiremockUrl: optionalUrl(process.env.WIREMOCK_URL, 'http://localhost:8091'),
  /** The host name the order service reaches WireMock on, for webhook URLs. */
  wiremockHost: process.env.WIREMOCK_HOST ?? 'wiremock',
  toxiproxyUrl: optionalUrl(process.env.TOXIPROXY_URL, 'http://localhost:8474'),
  jaegerUrl: optionalUrl(process.env.JAEGER_URL, 'http://localhost:16686'),
  prometheusUrl: optionalUrl(process.env.PROMETHEUS_URL, 'http://localhost:9090'),
  lokiUrl: optionalUrl(process.env.LOKI_URL, 'http://localhost:3100'),
};

function optionalUrl(value: string | undefined, fallback: string): string | undefined {
  if (value === 'none') return undefined;
  return value || fallback;
}

export const TOPICS = {
  placed: 'orders.placed',
  confirmed: 'orders.confirmed',
  rejected: 'orders.rejected',
  deadLetter: 'orders.dlq',
} as const;
