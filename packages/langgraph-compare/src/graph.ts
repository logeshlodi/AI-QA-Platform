// The failure-to-bug workflow built on LangGraph.js, for Sprint A6's comparison with this repository's
// own runtime (ADR 0021). It asks the model exactly what `runFailureToBugTask` in @aiqa/ai-agents asks:
// the same Triage prompt, the same two read-only tools, the same answer schema, the same tool budget,
// and the same bug agent after a product verdict. What differs is who runs the loop: here LangGraph's
// StateGraph does, with one node per model round, one per tool round and one for the bug report, and
// LangGraph's checkpointer keeps the state between nodes so a crashed run can carry on.
//
// The model is the AI SDK model the rest of the platform uses, called from inside the nodes. LangGraph
// does not need LangChain's chat models for that, and using the same model object keeps the comparison
// about the runtime and not about two model clients.
import {
  type AgentRunRecord,
  bugInputOf,
  type BugSeverity,
  CollectingLog,
  emptyReport,
  failureReason,
  type FailureToBugTask,
  firstLine,
  guardPrompt,
  guardToolResult,
  type GuardrailReport,
  mergeReports,
  type ModelChoice,
  promptRef,
  reportBug,
  reportHasFindings,
  resolveGuardrails,
  type RunLog,
  runRecord,
  type TaskRun,
  type ToolCallRecord,
  TRIAGE_NEXT_STEP,
  TRIAGE_SYSTEM,
  triageOutputSchema,
  triagePrompt,
  triageTools,
  type TriageContext,
  type TriageVerdict,
} from '@aiqa/ai-agents';
import {
  Annotation,
  type BaseCheckpointSaver,
  END,
  MemorySaver,
  START,
  StateGraph,
} from '@langchain/langgraph';
import { generateText, type ModelMessage, Output, tool, type ToolSet } from 'ai';

/** Triage's default budget in this repository's runtime (triage/agent.ts), so both runtimes match. */
export const TRIAGE_TOOL_BUDGET = 2;

/** A tool call the model asked for in its last round, waiting for the tools node to run it. */
interface PendingCall {
  toolCallId: string;
  toolName: string;
  input: unknown;
}

/** Appends lists; LangGraph calls this to merge a node's update into the state. */
const append = <T>(a: T[], b: T[]): T[] => [...a, ...b];

/**
 * Everything the run knows, kept by LangGraph between nodes and written by the checkpointer after
 * each one. Lists grow by appending and counts by adding, so a node returns only what it added.
 */
export const FailureToBugState = Annotation.Root({
  failure: Annotation<TriageContext>(),
  messages: Annotation<ModelMessage[]>({ reducer: append, default: () => [] }),
  pending: Annotation<PendingCall[]>({ reducer: (_old, next) => next, default: () => [] }),
  toolCalls: Annotation<ToolCallRecord[]>({ reducer: append, default: () => [] }),
  steps: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  inputTokens: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  outputTokens: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  guardrails: Annotation<GuardrailReport>({ reducer: mergeReports, default: emptyReport }),
  verdict: Annotation<TriageVerdict | undefined>(),
  severity: Annotation<BugSeverity | undefined>(),
  startedAt: Annotation<number>(),
});
type State = typeof FailureToBugState.State;
type Update = typeof FailureToBugState.Update;

export interface FailureToBugGraphOptions {
  model: ModelChoice;
  /** Every run-log line the agents write; the comparison reads them to score the task. */
  log: RunLog;
  maxToolCalls?: number;
  timeoutMs?: number;
  /** Where LangGraph keeps the state after each node. Default: in memory, lost when the process ends. */
  checkpointer?: BaseCheckpointSaver;
}

/** The verdict when the model could not answer, the same one this repository's Triage gives. */
function noVerdict(failure: TriageContext): TriageVerdict {
  return {
    label: 'unknown',
    confidence: 'low',
    reason: 'No rule matched and no model answer was available.',
    evidence: [`error: ${firstLine(failure.errorMessage)}`],
    nextStep: 'Open the trace and decide by hand.',
    source: 'none',
  };
}

/** The tools as the model sees them: names, descriptions and input schemas, but no `execute`. */
function offeredTools(failure: TriageContext): ToolSet {
  const offered: ToolSet = {};
  for (const t of triageTools(failure))
    offered[t.name] = tool({ description: t.description, inputSchema: t.input });
  return offered;
}

/**
 * Builds the graph: start -> think -> (tools -> think)* -> bug? -> end. The loop between think and
 * tools is the part our runtime does inside `runAgent`; here every turn of it is a node, so it is
 * visible, checkpointed and resumable, and the budget is checked in the nodes as runAgent checks it.
 */
export function buildFailureToBugGraph(options: FailureToBugGraphOptions) {
  const budget = options.maxToolCalls ?? TRIAGE_TOOL_BUDGET;
  const modelLabel = options.model.label;
  const guard = resolveGuardrails(modelLabel);

  const logTriage = (state: State, verdict: TriageVerdict, fallbackReason?: string): void => {
    const answered = verdict.source === 'model';
    options.log.write(
      runRecord({
        agent: 'triage',
        durationMs: Date.now() - state.startedAt,
        model: modelLabel,
        source: answered ? 'model' : 'rules',
        ...(answered ? { prompt: promptRef('triage') } : { fallbackReason }),
        input: {
          testId: state.failure.testId,
          title: state.failure.title,
          error: firstLine(state.failure.errorMessage),
        },
        output: verdict,
        toolCalls: state.toolCalls,
        ...(answered
          ? { tokens: { input: state.inputTokens, output: state.outputTokens }, steps: state.steps }
          : {}),
        ...(reportHasFindings(state.guardrails) ? { guardrails: state.guardrails } : {}),
      }),
    );
  };

  /** Guards the prompt once and puts it first in the conversation. */
  const start = (state: State): Update => {
    const report = emptyReport();
    const prompt = guardPrompt(triagePrompt(state.failure), guard, report);
    return { messages: [{ role: 'user', content: prompt }], guardrails: report, startedAt: Date.now() };
  };

  /** One model round: either tool calls to run, or the answer in Triage's schema. */
  const think = async (state: State): Promise<Update> => {
    const model = options.model.model;
    if (!model) {
      const verdict = noVerdict(state.failure);
      logTriage(state, verdict, 'no model configured');
      return { verdict, pending: [] };
    }
    // The same stop as runAgent: past the budget the model gets no tools; one round later, it is cut off.
    if (state.steps >= budget + 2) {
      const verdict = noVerdict(state.failure);
      logTriage(state, verdict, 'the model kept calling tools past its budget');
      return { verdict, pending: [] };
    }
    try {
      const result = await generateText({
        model,
        system: TRIAGE_SYSTEM,
        messages: state.messages,
        tools: offeredTools(state.failure),
        ...(state.toolCalls.length >= budget ? { activeTools: [] } : {}),
        output: Output.object({ schema: triageOutputSchema }),
        temperature: 0,
        abortSignal: AbortSignal.timeout(options.timeoutMs ?? 900_000),
      });
      const usage = {
        steps: 1,
        inputTokens: result.usage.inputTokens ?? 0,
        outputTokens: result.usage.outputTokens ?? 0,
      };
      if (result.toolCalls.length > 0)
        return {
          ...usage,
          messages: result.response.messages,
          pending: result.toolCalls.map((c) => ({
            toolCallId: c.toolCallId,
            toolName: c.toolName,
            input: c.input,
          })),
        };
      const answer = result.output;
      const verdict: TriageVerdict = { ...answer, nextStep: TRIAGE_NEXT_STEP[answer.label], source: 'model' };
      const after = {
        ...state,
        steps: state.steps + 1,
        inputTokens: state.inputTokens + usage.inputTokens,
        outputTokens: state.outputTokens + usage.outputTokens,
      };
      logTriage(after, verdict);
      return { ...usage, verdict, pending: [] };
    } catch (error) {
      const verdict = noVerdict(state.failure);
      logTriage(state, verdict, failureReason(error));
      return { verdict, pending: [] };
    }
  };

  /** One tool round: runs what the model asked for, within the budget, and hands the results back. */
  const act = async (state: State): Promise<Update> => {
    const tools = new Map(triageTools(state.failure).map((t) => [t.name, t]));
    const records: ToolCallRecord[] = [];
    const report = emptyReport();
    const results: ModelMessage[] = [];
    for (const call of state.pending) {
      const began = Date.now();
      const record = (status: ToolCallRecord['status'], error?: string): void => {
        records.push({
          tool: call.toolName,
          input: call.input,
          status,
          error,
          durationMs: Date.now() - began,
        });
      };
      let value: unknown;
      const known = tools.get(call.toolName);
      if (state.toolCalls.length + records.length >= budget) {
        record('over-budget');
        value = { error: 'Tool budget used up. Answer now with what you have.' };
      } else if (!known) {
        record('error', `no tool named ${call.toolName}`);
        value = { error: `There is no tool named ${call.toolName}.` };
      } else {
        try {
          const raw = await known.run(known.input.parse(call.input));
          record('ok');
          value = guardToolResult(call.toolName, raw, guard, report);
        } catch (error) {
          const message = (error as Error).message;
          record('error', message);
          value = { error: message };
        }
      }
      results.push({
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: call.toolCallId,
            toolName: call.toolName,
            // A JSON round trip: the model needs plain data, and so does the checkpointer.
            output: { type: 'json', value: JSON.parse(JSON.stringify(value ?? null)) },
          },
        ],
      });
    }
    return { messages: results, toolCalls: records, pending: [], guardrails: report };
  };

  /** The same bug agent our runtime uses, only for a product verdict (the hand-off is checked inside). */
  const bug = async (state: State): Promise<Update> => {
    const input = state.verdict ? bugInputOf(state.failure, state.verdict) : undefined;
    if (!input) return {};
    const report = await reportBug(input, {
      model: options.model,
      log: options.log,
      timeoutMs: options.timeoutMs,
    });
    return { severity: report.severity };
  };

  return new StateGraph(FailureToBugState)
    .addNode('start', start)
    .addNode('think', think)
    .addNode('tools', act)
    .addNode('bug', bug)
    .addEdge(START, 'start')
    .addEdge('start', 'think')
    .addConditionalEdges(
      'think',
      (s: State) => (s.pending.length > 0 ? 'tools' : s.verdict?.label === 'product' ? 'bug' : END),
      ['tools', 'bug', END],
    )
    .addEdge('tools', 'think')
    .addEdge('bug', END)
    .compile({ checkpointer: options.checkpointer ?? new MemorySaver() });
}

export interface LangGraphTaskOptions {
  model: ModelChoice;
  log?: RunLog;
  timeoutMs?: number;
  maxToolCalls?: number;
  checkpointer?: BaseCheckpointSaver;
  /** LangGraph's name for one run's saved state. Give the same one again to resume a crashed run. */
  threadId?: string;
}

/**
 * Runs one task on LangGraph and returns what `scoreTask` scores, the same shape our runtime returns.
 * With a checkpointer and a thread id that already holds a crashed run, it carries on from the last
 * node that finished instead of starting over.
 */
export async function runFailureToBugTaskOnLangGraph(
  task: FailureToBugTask,
  options: LangGraphTaskOptions,
): Promise<TaskRun & { records: AgentRunRecord[] }> {
  const log = new CollectingLog(options.log);
  const began = Date.now();
  const graph = buildFailureToBugGraph({ ...options, log });
  const config = { configurable: { thread_id: options.threadId ?? `${task.id}-${began}` } };
  const saved = await graph.getState(config);
  // A thread with work left (`next` not empty) resumes from its checkpoint: LangGraph's input is null.
  const state = await graph.invoke(saved.next.length > 0 ? null : { failure: task.input }, config);
  return {
    label: state.verdict?.label ?? 'unknown',
    ...(state.severity ? { severity: state.severity } : {}),
    records: log.records,
    durationMs: Date.now() - began,
  };
}
