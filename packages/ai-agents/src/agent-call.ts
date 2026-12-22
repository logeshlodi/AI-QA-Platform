// askModel: one structured question to a model, with the run log, a timeout and the guardrails
// applied.
import type { z } from 'zod';
import type { RunLog } from './log';
import type { ModelChoice } from './model';
import { runAgent, runRecord } from './runtime';
import { failureReason, type GuardrailOptions, reportHasFindings } from './guardrails';

export interface AgentCallOptions {
  model?: ModelChoice;
  log?: RunLog;
  timeoutMs?: number;
  /** Overrides for PII masking, injection detection and the token budget. */
  guardrails?: GuardrailOptions;
}

/**
 * One model call with no tools, logged, that never throws: the shape every one-shot agent shares.
 * Returns the parsed answer, or undefined with the reason (no model, timeout, bad JSON, schema).
 */
export async function askModel<O>(
  agent: string,
  call: {
    system: string;
    prompt: string;
    output: z.ZodType<O>;
    logInput: unknown;
    logOutput?: (o: O) => unknown;
    /** The run log's label for the system prompt, from promptRef(): `flaky@1`. */
    promptRef?: string;
    /** The hallucination check on the answer (grounding.ts); false for agents that make new values. */
    grounding?: boolean;
  },
  options: AgentCallOptions,
): Promise<{ output?: O; reason?: string }> {
  const started = Date.now();
  const base = { agent, model: options.model?.label ?? 'off', input: call.logInput, toolCalls: [] };
  if (!options.model?.model) {
    options.log?.write(
      runRecord({
        ...base,
        durationMs: 0,
        source: 'rules',
        fallbackReason: 'no model configured',
        output: null,
      }),
    );
    return { reason: 'no model configured' };
  }
  // The same request to the same model is answered from the cache when one is set (answer-cache.ts).
  // A kept answer that no longer fits the agent's schema is asked again rather than trusted.
  const cache = options.model.cache;
  const key = { model: options.model.label, agent, system: call.system, prompt: call.prompt };
  const kept = cache ? call.output.safeParse(cache.get(key)) : undefined;
  if (kept?.success) {
    options.log?.write(
      runRecord({
        ...base,
        durationMs: 0,
        source: 'model',
        prompt: call.promptRef,
        output: call.logOutput ? call.logOutput(kept.data) : kept.data,
        cached: true,
      }),
    );
    return { output: kept.data };
  }
  try {
    const run = await runAgent({
      agent,
      model: options.model.model,
      modelLabel: options.model.label,
      system: call.system,
      prompt: call.prompt,
      tools: [],
      output: call.output,
      maxToolCalls: 0,
      timeoutMs: options.timeoutMs,
      guardrails: options.guardrails,
      grounding: call.grounding,
    });
    options.log?.write(
      runRecord({
        ...base,
        durationMs: run.durationMs,
        source: 'model',
        prompt: call.promptRef,
        output: call.logOutput ? call.logOutput(run.output) : run.output,
        tokens: run.tokens,
        steps: run.steps,
        guardrails: reportHasFindings(run.guardrails) ? run.guardrails : undefined,
        ungrounded: run.ungrounded,
      }),
    );
    cache?.set(key, run.output);
    return { output: run.output };
  } catch (error) {
    const reason = failureReason(error);
    options.log?.write(
      runRecord({
        ...base,
        durationMs: Date.now() - started,
        source: 'rules',
        fallbackReason: reason,
        prompt: call.promptRef,
        output: null,
      }),
    );
    return { reason };
  }
}
