// Tracing for agents (Phase 11, Sprint A1): every agent call, tool call and workflow step as an
// OpenTelemetry span with the Gen AI conventions (`gen_ai.*` attributes). Spans always go to
// .aiqa/agents/spans.jsonl, so a trace can be read without a backend; when
// OTEL_EXPORTER_OTLP_ENDPOINT is set (the stack's Jaeger, Tempo in the cluster) they go there too.
import fs from 'node:fs';
import path from 'node:path';
import { type Attributes, context, SpanStatusCode, trace, type Tracer } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { type ExportResult, ExportResultCode, hrTimeToMilliseconds } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchSpanProcessor,
  type ReadableSpan,
  SimpleSpanProcessor,
  type SpanExporter,
  type SpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';

/** Repository root: packages/ai-agents/src -> ../../.. */
export const AGENT_SPANS_FILE = path.resolve(__dirname, '..', '..', '..', '.aiqa', 'agents', 'spans.jsonl');

/** The tracer name every agent span is recorded under. */
export const AGENT_TRACER = '@aiqa/ai-agents';

/** Operation names from the OpenTelemetry Gen AI conventions, the ones this package uses. */
export type GenAiOperation = 'invoke_agent' | 'execute_tool' | 'chat';

export interface GenAiSpan {
  operation: GenAiOperation;
  /** The agent's name (`triage`), or a workflow step's kind. */
  agent?: string;
  tool?: string;
  /** The model as asked for, e.g. `qwen2.5-coder:7b`. */
  model?: string;
  /** Who serves the model: `ollama`, `openai`. */
  provider?: string;
  /** Ties the spans of one run together: the workflow or run id. */
  conversationId?: string;
  /** Anything else worth seeing in the trace, under the package's own `aiqa.` prefix. */
  extra?: Record<string, string | number | boolean>;
}

/**
 * The span's attributes, by the Gen AI conventions' names. Written out rather than imported: those
 * names live in the conventions' "incubating" entry point, which may move between releases.
 */
export function genAiAttributes(span: GenAiSpan): Attributes {
  const attributes: Attributes = { 'gen_ai.operation.name': span.operation };
  if (span.agent) attributes['gen_ai.agent.name'] = span.agent;
  if (span.tool) attributes['gen_ai.tool.name'] = span.tool;
  if (span.model) attributes['gen_ai.request.model'] = span.model;
  if (span.provider) attributes['gen_ai.provider.name'] = span.provider;
  if (span.conversationId) attributes['gen_ai.conversation.id'] = span.conversationId;
  for (const [key, value] of Object.entries(span.extra ?? {})) attributes[`aiqa.${key}`] = value;
  return attributes;
}

/** The conventions' span name: the operation, then what it acts on. */
export function genAiSpanName(span: GenAiSpan): string {
  const target = span.agent ?? span.tool ?? span.model;
  return target ? `${span.operation} ${target}` : span.operation;
}

/** What the work inside a span can add once it knows: tokens used, and anything else. */
export interface SpanRecorder {
  usage(tokens: { input?: number; output?: number }): void;
  set(key: string, value: string | number | boolean): void;
}

/**
 * Runs `fn` inside a Gen AI span. Spans started inside it become its children, so a workflow run
 * reads as one trace with a span per step. A thrown error marks the span as failed and is rethrown.
 * With no tracing started the global tracer is a no-op and this costs next to nothing.
 */
export async function inAgentSpan<T>(
  span: GenAiSpan,
  fn: (recorder: SpanRecorder) => Promise<T>,
  tracer: Tracer = trace.getTracer(AGENT_TRACER),
): Promise<T> {
  return tracer.startActiveSpan(genAiSpanName(span), { attributes: genAiAttributes(span) }, async (live) => {
    const recorder: SpanRecorder = {
      usage: ({ input, output }) => {
        if (input !== undefined) live.setAttribute('gen_ai.usage.input_tokens', input);
        if (output !== undefined) live.setAttribute('gen_ai.usage.output_tokens', output);
      },
      set: (key, value) => live.setAttribute(`aiqa.${key}`, value),
    };
    try {
      const result = await fn(recorder);
      live.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      live.recordException(error instanceof Error ? error : new Error(message));
      live.setStatus({ code: SpanStatusCode.ERROR, message: message.slice(0, 500) });
      throw error;
    } finally {
      live.end();
    }
  });
}

/** One span as a line of spans.jsonl. */
export interface SpanLine {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  startedAt: string;
  durationMs: number;
  status: 'ok' | 'error' | 'unset';
  error?: string;
  attributes: Attributes;
}

/** Turns a finished span into its line. Exported for its unit test. */
export function spanLine(span: ReadableSpan): SpanLine {
  const status = (['unset', 'ok', 'error'] as const)[span.status.code] ?? 'unset';
  return {
    traceId: span.spanContext().traceId,
    spanId: span.spanContext().spanId,
    ...(span.parentSpanContext ? { parentSpanId: span.parentSpanContext.spanId } : {}),
    name: span.name,
    startedAt: new Date(hrTimeToMilliseconds(span.startTime)).toISOString(),
    durationMs: Math.round(hrTimeToMilliseconds(span.duration) * 1000) / 1000,
    status,
    ...(span.status.message ? { error: span.status.message } : {}),
    attributes: span.attributes,
  };
}

/** Appends finished spans to a JSONL file: the run log's view of a trace, with no backend needed. */
export class JsonlSpanExporter implements SpanExporter {
  constructor(private readonly file = AGENT_SPANS_FILE) {}

  export(spans: ReadableSpan[], done: (result: ExportResult) => void): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, spans.map((s) => `${JSON.stringify(spanLine(s))}\n`).join(''));
      done({ code: ExportResultCode.SUCCESS });
    } catch (error) {
      // A trace that cannot be written must not stop the agent that produced it.
      done({
        code: ExportResultCode.FAILED,
        error: error instanceof Error ? error : new Error(String(error)),
      });
    }
  }

  async shutdown(): Promise<void> {
    // Each export writes straight to the file, so there is nothing buffered to flush.
  }
}

export interface AgentTracing {
  tracer: Tracer;
  /** Sends what is buffered and stops; call it before the process exits. */
  shutdown(): Promise<void>;
}

/**
 * Starts tracing for this process. Spans go to the JSONL file always and to the OTLP endpoint when
 * one is set. `register: false` keeps the provider out of the global API, for tests.
 */
export function startAgentTracing(
  options: {
    serviceName?: string;
    endpoint?: string;
    file?: string;
    /** Extra processors, e.g. an in-memory exporter in a test. */
    processors?: SpanProcessor[];
    register?: boolean;
  } = {},
): AgentTracing {
  const endpoint = options.endpoint ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const processors: SpanProcessor[] = [
    // Written as each span ends, so a run that crashes still leaves its trace up to that point.
    new SimpleSpanProcessor({ exporter: new JsonlSpanExporter(options.file) }),
    ...(endpoint
      ? [
          new BatchSpanProcessor({
            exporter: new OTLPTraceExporter({ url: `${endpoint.replace(/\/$/, '')}/v1/traces` }),
          }),
        ]
      : []),
    ...(options.processors ?? []),
  ];
  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': options.serviceName ?? 'aiqa-agents' }),
    spanProcessors: processors,
  });
  // Child spans find their parent through the async context; without a manager they all start fresh.
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  if (options.register !== false) trace.setGlobalTracerProvider(provider);
  return { tracer: provider.getTracer(AGENT_TRACER), shutdown: () => provider.shutdown() };
}
