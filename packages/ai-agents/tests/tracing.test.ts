// Tracing for agents (Phase 11, Sprint A1): Gen AI spans, nested per step, written to spans.jsonl.
// An in-memory exporter beside the file shows what an OTLP backend (Jaeger, Tempo) would receive.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type AgentTracing,
  genAiAttributes,
  genAiSpanName,
  inAgentSpan,
  type SpanLine,
  startAgentTracing,
} from '../src';

let tracing: AgentTracing | undefined;
afterEach(async () => {
  await tracing?.shutdown();
  tracing = undefined;
});

function start() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-spans-')), 'spans.jsonl');
  const memory = new InMemorySpanExporter();
  tracing = startAgentTracing({
    file,
    endpoint: '',
    register: false,
    processors: [new SimpleSpanProcessor({ exporter: memory })],
  });
  const lines = (): SpanLine[] =>
    fs
      .readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as SpanLine);
  return { tracer: tracing.tracer, memory, lines };
}

describe('genAiAttributes and genAiSpanName', () => {
  it('uses the Gen AI convention names and leaves out what is not known', () => {
    expect(
      genAiAttributes({
        operation: 'invoke_agent',
        agent: 'triage',
        model: 'qwen2.5-coder:7b',
        provider: 'ollama',
        conversationId: 'wf-1',
        extra: { 'step.id': 'triage' },
      }),
    ).toEqual({
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'triage',
      'gen_ai.request.model': 'qwen2.5-coder:7b',
      'gen_ai.provider.name': 'ollama',
      'gen_ai.conversation.id': 'wf-1',
      'aiqa.step.id': 'triage',
    });
    expect(genAiAttributes({ operation: 'chat' })).toEqual({ 'gen_ai.operation.name': 'chat' });
  });

  it('names a span by its operation and what it acts on', () => {
    expect(genAiSpanName({ operation: 'invoke_agent', agent: 'triage' })).toBe('invoke_agent triage');
    expect(genAiSpanName({ operation: 'execute_tool', tool: 'read-run' })).toBe('execute_tool read-run');
    expect(genAiSpanName({ operation: 'chat' })).toBe('chat');
  });
});

describe('inAgentSpan', () => {
  it('records a three-step run as one trace with a child span per step', async () => {
    const { tracer, lines } = start();
    await inAgentSpan(
      { operation: 'invoke_agent', agent: 'workflow', conversationId: 'wf-1' },
      async () => {
        for (const kind of ['list-specs', 'run-specs', 'triage'])
          await inAgentSpan(
            { operation: 'invoke_agent', agent: kind, conversationId: 'wf-1' },
            async (span) => span.usage({ input: 100, output: 20 }),
            tracer,
          );
      },
      tracer,
    );

    const spans = lines();
    const root = spans.find((s) => s.name === 'invoke_agent workflow')!;
    const steps = spans.filter((s) => s !== root);
    expect(steps.map((s) => s.name)).toEqual([
      'invoke_agent list-specs',
      'invoke_agent run-specs',
      'invoke_agent triage',
    ]);
    expect(root.parentSpanId).toBeUndefined();
    for (const step of steps) {
      expect(step.traceId).toBe(root.traceId);
      expect(step.parentSpanId).toBe(root.spanId);
      expect(step.status).toBe('ok');
      expect(step.attributes).toMatchObject({
        'gen_ai.usage.input_tokens': 100,
        'gen_ai.usage.output_tokens': 20,
        'gen_ai.conversation.id': 'wf-1',
      });
    }
  });

  it('marks a failed step as an error, keeps the message and rethrows', async () => {
    const { tracer, lines, memory } = start();
    await expect(
      inAgentSpan(
        { operation: 'execute_tool', tool: 'run-specs' },
        async () => {
          throw new Error('the site did not answer');
        },
        tracer,
      ),
    ).rejects.toThrow('the site did not answer');
    expect(lines()[0]).toMatchObject({
      name: 'execute_tool run-specs',
      status: 'error',
      error: 'the site did not answer',
    });
    expect(memory.getFinishedSpans()[0]!.events.map((e) => e.name)).toEqual(['exception']);
  });

  it('sends the same spans to every processor, as an OTLP backend would receive them', async () => {
    const { tracer, lines, memory } = start();
    await inAgentSpan(
      { operation: 'chat', model: 'qwen2.5-coder:7b' },
      async (s) => s.set('cached', false),
      tracer,
    );
    expect(memory.getFinishedSpans().map((s) => s.spanContext().spanId)).toEqual(
      lines().map((l) => l.spanId),
    );
    expect(lines()[0]!.attributes).toMatchObject({
      'aiqa.cached': false,
      'gen_ai.request.model': 'qwen2.5-coder:7b',
    });
  });

  it('returns what the work returns', async () => {
    const { tracer } = start();
    expect(await inAgentSpan({ operation: 'chat' }, async () => 42, tracer)).toBe(42);
  });
});
