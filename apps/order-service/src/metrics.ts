import { monitorEventLoopDelay, PerformanceObserver } from 'node:perf_hooks';
import { metrics } from '@opentelemetry/api';
import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { MeterProvider } from '@opentelemetry/sdk-metrics';
import { config } from './config';

/**
 * OpenTelemetry metrics, exported in Prometheus format on METRICS_PORT/metrics.
 * Prometheus scrapes them; Grafana charts them; the data suite asserts on them.
 */
// The exporter binds to localhost by default, which nothing outside a container can reach.
const exporter = new PrometheusExporter({ host: '0.0.0.0', port: config.metricsPort });
const provider = new MeterProvider({ readers: [exporter] });
metrics.setGlobalMeterProvider(provider);
const meter = metrics.getMeter('order-service');

export const ordersProcessed = meter.createCounter('orders_processed', {
  description: 'Orders handled, by outcome: confirmed, rejected, duplicate, invalid',
});
export const processingSeconds = meter.createHistogram('order_processing_seconds', {
  description: 'Time from receiving an order message to publishing the result',
  unit: 's',
  advice: { explicitBucketBoundaries: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5] },
});

export const transactionRetries = meter.createCounter('order_transaction_retries', {
  description: 'Order transactions retried after Postgres chose them as a deadlock or serialization victim',
});

export const handlingRetries = meter.createCounter('order_handling_retries', {
  description: 'Retries of an order message while a dependency (Postgres, MongoDB, Kafka) was unreachable',
});

/**
 * Every HTTP answer, by method, route (routeOf) and status class: an error shows here as a 4xx or 5xx
 * step, beside its log line and its trace (tests/faults/error-signals.spec.ts).
 */
export const httpResponses = meter.createCounter('http_server_responses', {
  description: 'HTTP answers, by method, route and status class (2xx, 4xx, 5xx)',
});
export const outboxSent = meter.createCounter('outbox_sent', {
  description: 'Outbox rows sent, by kind: kafka, rabbit, payment-void',
});
export const outboxFailures = meter.createCounter('outbox_failures', {
  description: 'Outbox sends that failed, by kind and whether the row was given up',
});
export const paymentCalls = meter.createHistogram('payment_call_seconds', {
  description: 'Calls to the payment gateway, by operation and outcome',
  unit: 's',
  advice: { explicitBucketBoundaries: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5] },
});

/**
 * The payment gateway's circuit (0 closed, 1 half-open, 2 open) and the most calls it had in flight at
 * once. The fault specs read both: the breaker opens under a slow gateway, and the bulkhead holds.
 */
export function observePayments(gateway: { breakerState(): string; bulkheadPeak(): number }): void {
  const states: Record<string, number> = { closed: 0, 'half-open': 1, open: 2 };
  meter
    .createObservableGauge('payment_circuit_state', { description: '0 closed, 1 half-open, 2 open' })
    .addCallback((result) => result.observe(states[gateway.breakerState()] ?? -1));
  meter
    .createObservableGauge('payment_bulkhead_peak', { description: 'Most payment calls in flight at once' })
    .addCallback((result) => result.observe(gateway.bulkheadPeak()));
}

/**
 * The outbox rows still to send, oldest first by age: a growing number means Kafka, RabbitMQ or the
 * gateway is not taking them.
 */
export function observeOutbox(pending: () => Promise<{ rows: number; oldestSeconds: number }>): void {
  let last = { rows: 0, oldestSeconds: 0 };
  const refresh = () =>
    void pending().then(
      (p) => (last = p),
      () => undefined,
    );
  setInterval(refresh, 2000).unref();
  meter
    .createObservableGauge('outbox_pending', { description: 'Outbox rows not yet sent or given up' })
    .addCallback((result) => result.observe(last.rows));
  meter
    .createObservableGauge('outbox_oldest_seconds', {
      description: 'Age of the oldest row not yet sent',
      unit: 's',
    })
    .addCallback((result) => result.observe(last.oldestSeconds));
}

/**
 * The service's own vital signs, for the bottleneck board (latency next to what may cause it):
 * CPU, memory, event-loop delay, garbage-collection pauses and Postgres connections in use.
 */
export function observeRuntime(pool: { totalCount: number; idleCount: number; waitingCount: number }): void {
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  const gc = meter.createHistogram('process_gc_pause_seconds', {
    description: 'Garbage-collection pauses, by kind',
    advice: { explicitBucketBoundaries: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25] },
  });
  const kinds: Record<number, string> = { 1: 'minor', 2: 'major', 4: 'incremental', 8: 'weakcb' };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      gc.record(entry.duration / 1000, {
        kind:
          kinds[(entry as PerformanceEntry & { detail?: { kind?: number } }).detail?.kind ?? 0] ?? 'other',
      });
  }).observe({ entryTypes: ['gc'] });

  meter
    .createObservableCounter('process_cpu_seconds', {
      description: 'CPU time used, user and system',
    })
    .addCallback((result) => {
      const { user, system } = process.cpuUsage();
      result.observe(user / 1e6, { mode: 'user' });
      result.observe(system / 1e6, { mode: 'system' });
    });
  meter
    .createObservableGauge('process_memory_bytes', { description: 'Resident set and V8 heap' })
    .addCallback((result) => {
      const m = process.memoryUsage();
      result.observe(m.rss, { kind: 'rss' });
      result.observe(m.heapUsed, { kind: 'heap_used' });
      result.observe(m.heapTotal, { kind: 'heap_total' });
    });
  meter
    .createObservableGauge('nodejs_event_loop_delay_seconds', {
      description: 'Event-loop delay since the last scrape',
    })
    .addCallback((result) => {
      result.observe(loop.percentile(50) / 1e9, { quantile: '0.5' });
      result.observe(loop.percentile(99) / 1e9, { quantile: '0.99' });
      result.observe(loop.max / 1e9, { quantile: '1' });
      loop.reset();
    });
  meter
    .createObservableGauge('pg_pool_connections', {
      description: 'Postgres connections: in use, idle, and queries waiting for one',
    })
    .addCallback((result) => {
      result.observe(pool.totalCount - pool.idleCount, { state: 'busy' });
      result.observe(pool.idleCount, { state: 'idle' });
      result.observe(pool.waitingCount, { state: 'waiting' });
    });
}

export const shutdownMetrics = () => provider.shutdown();
