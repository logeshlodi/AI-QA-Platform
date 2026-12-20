// `aiqa agents compare-models <a> <b>` (Phase 12, Sprint I7): the labelled agent evals on two models
// side by side, in one Markdown report. A model is named as the run log labels it: the provider, a
// colon, then the model, as in "ollama:qwen3:8b" or "openai:gpt-6-luna". Each eval runs on the first
// model, then on the second, with the same cases; the report shows each score against the agent's
// gate and which model did better. It needs the models, so it is a laptop run.
import { HOSTED_PROVIDERS } from '../providers/hosted';
import type { AgentModelEnv, ModelChoice } from '../model';
import type { AgentEval, EvalContext } from './index';

const PROVIDERS = ['ollama', 'openai-compatible', ...HOSTED_PROVIDERS] as const;

/**
 * The model settings for "provider:model", over the rest of the environment. Only the first colon
 * splits, since Ollama's model names have their own ("qwen3:8b").
 */
export function modelEnv<E extends Partial<AgentModelEnv>>(spec: string, env: E): E {
  const at = spec.indexOf(':');
  const provider = at > 0 ? spec.slice(0, at) : '';
  const model = at > 0 ? spec.slice(at + 1).trim() : '';
  if (!(PROVIDERS as readonly string[]).includes(provider) || !model)
    throw new Error(
      `A model is "provider:model", for example ollama:qwen3:8b or openai:gpt-6-luna; the provider is one of ${PROVIDERS.join(', ')}. Not "${spec}".`,
    );
  return {
    ...env,
    AI_ENABLED: true,
    AGENT_PROVIDER: provider,
    AGENT_MODEL: model,
    ...(provider === 'ollama' ? { OLLAMA_MODEL: model } : {}),
  } as E;
}

export interface ModelScore {
  correct: number;
  total: number;
  minutes: number;
  /** Set when the eval threw (the model is down, the key is wrong): its cases count as not passed. */
  error?: string;
}

export interface ComparisonRow {
  agent: string;
  gate: number;
  a: ModelScore;
  b: ModelScore;
}

const share = (s: ModelScore) => (s.total ? s.correct / s.total : 0);

async function score(e: AgentEval, ctx: EvalContext): Promise<ModelScore> {
  const began = Date.now();
  try {
    const report = await e.run(ctx);
    return { correct: report.correct, total: report.total, minutes: (Date.now() - began) / 60000 };
  } catch (error) {
    return { correct: 0, total: 0, minutes: (Date.now() - began) / 60000, error: (error as Error).message };
  }
}

/** Every eval on both models, one agent at a time (a local model serves one request at a time). */
export async function compareModels(
  evals: readonly AgentEval[],
  a: ModelChoice,
  b: ModelChoice,
  ctx: Omit<EvalContext, 'model'> = {},
  progress: (line: string) => void = () => {},
): Promise<ComparisonRow[]> {
  const rows: ComparisonRow[] = [];
  for (const e of evals) {
    progress(`${e.agent}: ${a.label}…`);
    const first = await score(e, { ...ctx, model: a });
    progress(`${e.agent}: ${b.label}…`);
    const second = await score(e, { ...ctx, model: b });
    rows.push({ agent: e.agent, gate: e.gate, a: first, b: second });
  }
  return rows;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

function cell(s: ModelScore, gate: number): string {
  if (s.error) return `did not run (${s.error.slice(0, 60)})`;
  return `${s.correct}/${s.total} = ${pct(share(s))}${share(s) >= gate ? '' : ' (below gate)'}, ${s.minutes.toFixed(1)} min`;
}

/** The report: a verdict line, then one row per agent. */
export function formatModelComparison(rows: readonly ComparisonRow[], a: string, b: string): string {
  const better = (r: ComparisonRow) => {
    if (r.a.error || r.b.error) return '-';
    const d = share(r.b) - share(r.a);
    if (Math.abs(d) < 0.005) return 'same';
    return d > 0 ? b : a;
  };
  const passes = (side: 'a' | 'b') => rows.filter((r) => !r[side].error && share(r[side]) >= r.gate).length;
  const minutes = (side: 'a' | 'b') => rows.reduce((n, r) => n + r[side].minutes, 0).toFixed(1);
  const lines = [
    `# Agent evals: ${a} against ${b}`,
    '',
    `${a} reaches ${passes('a')} of ${rows.length} gates in ${minutes('a')} minutes; ${b} reaches ${passes('b')} in ${minutes('b')} minutes.`,
    '',
    `| Agent | Gate | ${a} | ${b} | Better |`,
    '| --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) => `| ${r.agent} | ${pct(r.gate)} | ${cell(r.a, r.gate)} | ${cell(r.b, r.gate)} | ${better(r)} |`,
    ),
  ];
  return lines.join('\n');
}
