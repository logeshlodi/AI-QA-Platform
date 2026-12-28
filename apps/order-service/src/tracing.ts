import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';
import type { CommandFailedEvent, CommandStartedEvent, CommandSucceededEvent, MongoClient } from 'mongodb';

/**
 * Distributed tracing with OpenTelemetry, on when OTEL_EXPORTER_OTLP_ENDPOINT is set (the Kubernetes
 * chart points it at Tempo). One order becomes one trace: the HTTP request that placed it, the Kafka
 * hop (trace context travels in the message headers, W3C traceparent), and the Postgres and MongoDB
 * calls that handled it.
 *
 * Import this module first: the Postgres instrumentation patches that library when it is loaded, so
 * it must be registered before anything requires it.
 *
 * MongoDB is traced from the driver's own command events (`traceMongoCommands` below), not by an
 * instrumentation package: @opentelemetry/instrumentation-mongodb only patches drivers below 8, and
 * the service runs the 8.x driver.
 */
export const enabled = Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT);
let provider: TracerProvider | undefined;

if (enabled) {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  provider = new TracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME ?? 'order-service',
    }),
    // The exporter reads OTEL_EXPORTER_OTLP_ENDPOINT and sends to its /v1/traces.
    spanProcessors: [new BatchSpanProcessor({ exporter: new OTLPTraceExporter() })],
  });
  trace.setGlobalTracerProvider(provider);
  registerInstrumentations({
    instrumentations: [
      // Health checks every few seconds would drown out the orders.
      new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => req.url === '/health' }),
      new PgInstrumentation(),
    ],
  });
}

const tracer = trace.getTracer('order-service');

/** W3C trace headers for the current span, to send with a Kafka message. Empty when tracing is off. */
export function traceHeaders(): Record<string, string> {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier;
}

/**
 * Runs `fn` as the processing span of a Kafka message, as a child of the trace that produced the
 * message when its headers carry one. Postgres and MongoDB calls inside become its children.
 */
export async function inMessageSpan<T>(
  name: string,
  headers: Map<string, string> | undefined,
  attributes: Record<string, string | number>,
  fn: () => Promise<T>,
): Promise<T> {
  const parent = propagation.extract(context.active(), Object.fromEntries(headers ?? []));
  return tracer.startActiveSpan(name, { kind: SpanKind.CONSUMER, attributes }, parent, async (span) => {
    try {
      return await fn();
    } catch (error) {
      span.recordException(error as Error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error).message });
      throw error;
    } finally {
      span.end();
    }
  });
}

/**
 * Runs an outgoing HTTP call as a client span and hands `fn` the trace headers to send, so the
 * gateway's side (WireMock's journal, a real acquirer) can be tied to the order's trace.
 */
export async function inClientSpan<T>(
  name: string,
  fn: (headers: Record<string, string>) => Promise<T>,
): Promise<T> {
  return tracer.startActiveSpan(name, { kind: SpanKind.CLIENT }, async (span) => {
    try {
      return await fn(traceHeaders());
    } catch (error) {
      span.recordException(error as Error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error).message });
      throw error;
    } finally {
      span.end();
    }
  });
}

/**
 * Traces every MongoDB command the client sends as a client span, a child of whatever span is active
 * when the command starts (the Kafka message's processing span, for the consumer). The client must be
 * created with `monitorCommands: true` so the driver emits the command events. Does nothing when
 * tracing is off.
 */
export function traceMongoCommands(client: MongoClient): void {
  if (!enabled) return;
  // The driver numbers each command it sends; started and finished events share that number.
  const open = new Map<number, ReturnType<typeof tracer.startSpan>>();
  client.on('commandStarted', (event: CommandStartedEvent) => {
    const target = event.command[event.commandName];
    const attributes: Record<string, string | number> = {
      'db.system': 'mongodb',
      'db.system.name': 'mongodb',
      'db.namespace': event.databaseName,
      'db.operation.name': event.commandName,
    };
    if (typeof target === 'string') attributes['db.collection.name'] = target;
    const [host, port] = event.address.split(':');
    if (host) attributes['server.address'] = host;
    if (port) attributes['server.port'] = Number(port);
    const name = typeof target === 'string' ? `${event.commandName} ${target}` : event.commandName;
    open.set(
      event.requestId,
      tracer.startSpan(name, { kind: SpanKind.CLIENT, attributes }, context.active()),
    );
  });
  client.on('commandSucceeded', (event: CommandSucceededEvent) => {
    open.get(event.requestId)?.end();
    open.delete(event.requestId);
  });
  client.on('commandFailed', (event: CommandFailedEvent) => {
    const span = open.get(event.requestId);
    if (!span) return;
    span.recordException(event.failure);
    span.setStatus({ code: SpanStatusCode.ERROR, message: event.failure.message });
    span.end();
    open.delete(event.requestId);
  });
}

/**
 * Runs `fn` outside any trace. The outbox relay sends rows from many orders at once; started inside
 * one order's span, its queries would be filed under that order's trace.
 */
export function outsideTrace<T>(fn: () => T): T {
  return context.with(ROOT_CONTEXT, fn);
}

/** The current trace id, for log lines (Grafana links a log line to its trace). */
export function currentTraceId(): string | undefined {
  const id = trace.getActiveSpan()?.spanContext().traceId;
  return id && id !== '00000000000000000000000000000000' ? id : undefined;
}

export const shutdownTracing = async () => {
  await provider?.shutdown();
};
