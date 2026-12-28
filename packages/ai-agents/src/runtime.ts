// runAgent: the loop every agent runs in, with tools, a step limit, guardrails and a record in the
// run log.
import { randomUUID } from 'node:crypto';
import { generateText, isStepCount, Output, tool, type LanguageModel, type ToolSet } from 'ai';
import type { z } from 'zod';
import {
  AgentRefusal,
  emptyReport,
  type GuardrailOptions,
  type GuardrailReport,
  guardPrompt,
  guardToolResult,
  resolveGuardrails,
} from './guardrails';
import { findUngrounded, type Ungrounded } from './grounding';
import type { AgentRunRecord, ToolCallRecord } from './log';
import { callCost } from './providers/prices';
import { denyWrites, type AgentTool, type Approver } from './tools';

export interface AgentRunOptions<O> {
  /** Name in the run log, e.g. "triage". */
  agent: string;
  model: LanguageModel;
  modelLabel: string;
  system: string;
  prompt: string;
  tools: AgentTool[];
  output: z.ZodType<O>;
  /** Tool calls allowed before the agent must answer. Default 6. */
  maxToolCalls?: number;
  approve?: Approver;
  timeoutMs?: number;
  /** The longest answer in tokens. A small model can repeat itself until the timeout without it. */
  maxOutputTokens?: number;
  /** 0, the default, gives the same answer to the same question. */
  temperature?: number;
  /** PII masking, injection detection and the token budget (guardrails/guard.ts). */
  guardrails?: GuardrailOptions;
  /**
   * Check the answer for names, numbers and selectors that are in none of the model's input
   * (grounding.ts). Default on; off for agents whose job is to make new values (test data).
   */
  grounding?: boolean;
}

export interface AgentRunResult<O> {
  output: O;
  toolCalls: ToolCallRecord[];
  steps: number;
  tokens: { input: number; output: number };
  durationMs: number;
  /** What was masked and flagged on the way to the model. */
  guardrails: GuardrailReport;
  /** What the answer holds that its input does not; absent when nothing, or the check is off. */
  ungrounded?: Ungrounded;
}

/**
 * Runs one agent: the model may call its tools up to the budget, then must answer in the output
 * schema. Every call is checked here, not by the model:
 *  - over budget: the tool is not run; the model is told to answer now,
 *  - a write tool: runs only if `approve` says yes for that exact call (default: never),
 *  - a tool that throws: the error goes back to the model as data, the run carries on,
 *  - the prompt and every tool result: masked and scanned for injection (guardrails),
 *  - the token budget: once spent, the model gets no more tools and must answer.
 * Throws when the model fails or answers outside the schema, and an AgentRefusal when a guardrail
 * stops the run; callers decide the fallback.
 */
export async function runAgent<O>(options: AgentRunOptions<O>): Promise<AgentRunResult<O>> {
  const started = Date.now();
  const budget = options.maxToolCalls ?? 6;
  const approve = options.approve ?? denyWrites;
  const calls: ToolCallRecord[] = [];
  // Everything the model is given, for the grounding check: the prompts and each tool result.
  const sources: string[] = [options.system, options.prompt];
  const guard = resolveGuardrails(options.modelLabel, options.guardrails);
  const report = emptyReport();
  const prompt = guardPrompt(options.prompt, guard, report);

  const tools: ToolSet = {};
  for (const t of options.tools) {
    tools[t.name] = tool({
      description: t.kind === 'write' ? `${t.description} (needs a person's approval)` : t.description,
      inputSchema: t.input,
      execute: async (input: unknown) => {
        const began = Date.now();
        const record = (status: ToolCallRecord['status'], error?: string): void => {
          calls.push({ tool: t.name, input, status, error, durationMs: Date.now() - began });
        };
        if (calls.length >= budget) {
          record('over-budget');
          return { error: 'Tool budget used up. Answer now with what you have.' };
        }
        if (t.kind === 'write' && !(await approve({ agent: options.agent, tool: t.name, input }))) {
          record('denied');
          return { error: 'A person declined this action. Do not retry it.' };
        }
        try {
          const result = await t.run(input);
          record('ok');
          sources.push(typeof result === 'string' ? result : (JSON.stringify(result) ?? ''));
          return guardToolResult(t.name, result, guard, report);
        } catch (error) {
          const message = (error as Error).message;
          record('error', message);
          return { error: message };
        }
      },
    });
  }

  const spent = (steps: readonly { usage?: { inputTokens?: number; outputTokens?: number } }[]) =>
    steps.reduce((n, s) => n + (s.usage?.inputTokens ?? 0) + (s.usage?.outputTokens ?? 0), 0);

  const result = await generateText({
    model: options.model,
    system: options.system,
    prompt,
    tools,
    // One step per tool round plus the answer; a model that keeps calling past the budget is cut
    // off. Past the token budget it gets one step without tools to answer, then is cut off too.
    stopWhen: [isStepCount(budget + 2), ({ steps }) => spent(steps) >= guard.maxTokens * 1.25],
    prepareStep: async ({ steps }) =>
      calls.length >= budget || spent(steps) >= guard.maxTokens ? { activeTools: [] } : {},
    output: Output.object({ schema: options.output }),
    temperature: options.temperature ?? 0,
    maxOutputTokens: options.maxOutputTokens,
    abortSignal: AbortSignal.timeout(options.timeoutMs ?? 900_000),
  });

  const used = (result.totalUsage.inputTokens ?? 0) + (result.totalUsage.outputTokens ?? 0);
  let output: O;
  try {
    output = result.output as O;
  } catch (error) {
    if (used >= guard.maxTokens)
      throw new AgentRefusal(
        'token-budget',
        `the run used ${used} tokens of its ${guard.maxTokens} before answering`,
      );
    throw error;
  }

  const ungrounded = options.grounding === false ? undefined : findUngrounded(output, sources);
  return {
    output,
    ...(ungrounded?.count ? { ungrounded } : {}),
    toolCalls: calls,
    steps: result.steps.length,
    tokens: { input: result.totalUsage.inputTokens ?? 0, output: result.totalUsage.outputTokens ?? 0 },
    durationMs: Date.now() - started,
    guardrails: report,
  };
}

/** Builds the run-log line for one run, so every agent logs the same shape. */
export function runRecord(
  fields: Omit<AgentRunRecord, 'id' | 'startedAt'> & { startedAt?: string },
): AgentRunRecord {
  const cost =
    fields.tokens && fields.costUsd === undefined ? callCost(fields.model, fields.tokens) : undefined;
  return {
    id: randomUUID(),
    startedAt: fields.startedAt ?? new Date().toISOString(),
    ...fields,
    ...(cost !== undefined ? { costUsd: cost } : {}),
  };
}
