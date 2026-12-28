// Chooses the model an agent uses (a local Ollama model, a hosted provider or none) from the
// environment.
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { Env } from '@aiqa/shared';
import type { LanguageModel } from 'ai';
import { createOllama } from 'ai-sdk-ollama';
import { AnswerCache } from './answer-cache';
import { hostedModel, isHostedProvider, type HostedEnv } from './providers/hosted';
import { patientFetch } from './providers/patient-fetch';
import { setModelPrice } from './providers/prices';

export type AgentModelEnv = Pick<
  Env,
  | 'AI_ENABLED'
  | 'OLLAMA_URL'
  | 'OLLAMA_MODEL'
  | 'AGENT_PROVIDER'
  | 'AGENT_MODEL'
  | 'AGENT_BASE_URL'
  | 'AGENT_API_KEY'
  | 'AGENT_THINK'
  | 'AGENT_JUDGE_MODEL'
  | 'AGENT_JUDGE_THINK'
  | 'AGENT_ANSWER_CACHE'
> &
  HostedEnv &
  Partial<Pick<Env, 'AGENT_PRICE_PER_MTOK' | 'AGENT_CONTEXT_TOKENS'>>;

/** The model an agent runs on, with a name for the run log. `undefined` model = rules only. */
export interface ModelChoice {
  model?: LanguageModel;
  /** e.g. "ollama:qwen3:8b", "openai-compatible:gpt-4.1-mini", "off". */
  label: string;
  /** Kept answers for one-shot calls (askModel), when AGENT_ANSWER_CACHE is set. */
  cache?: AnswerCache;
}

/**
 * Factory: the one place that decides which model agents use (ADR 0014).
 * Off unless asked for: AI_ENABLED=true or an explicit AGENT_PROVIDER.
 */
export function chooseModel(env: AgentModelEnv, options: { fetch?: typeof fetch } = {}): ModelChoice {
  const choice = providerModel(env, options);
  if (choice.model && env.AGENT_PRICE_PER_MTOK) setModelPrice(choice.label, env.AGENT_PRICE_PER_MTOK);
  return choice.model && env.AGENT_ANSWER_CACHE
    ? { ...choice, cache: new AnswerCache(env.AGENT_ANSWER_CACHE) }
    : choice;
}

function providerModel(env: AgentModelEnv, options: { fetch?: typeof fetch }): ModelChoice {
  const provider = env.AGENT_PROVIDER === 'auto' ? (env.AI_ENABLED ? 'ollama' : 'off') : env.AGENT_PROVIDER;
  if (provider === 'off') return { label: 'off' };
  if (isHostedProvider(provider)) return hostedModel(provider, env, options);
  if (provider === 'ollama') {
    const name = env.AGENT_MODEL ?? env.OLLAMA_MODEL;
    const ollama = createOllama({ baseURL: env.OLLAMA_URL, fetch: options.fetch ?? patientFetch });
    // Ollama's own window is 4096 tokens on a small machine, and it drops the start of a longer prompt
    // without an error: the instructions go first. In nightly run 32 no automate case kept them.
    const settings = env.AGENT_CONTEXT_TOKENS ? { options: { num_ctx: env.AGENT_CONTEXT_TOKENS } } : {};
    if (env.AGENT_THINK === undefined) return { model: ollama(name, settings), label: `ollama:${name}` };
    return {
      model: ollama(name, { ...settings, think: env.AGENT_THINK }),
      label: `ollama:${name}${env.AGENT_THINK ? '' : ' (no thinking)'}`,
    };
  }
  if (!env.AGENT_BASE_URL || !env.AGENT_MODEL) {
    throw new Error(
      'AGENT_PROVIDER=openai-compatible needs AGENT_BASE_URL and AGENT_MODEL (and usually AGENT_API_KEY).',
    );
  }
  const hosted = createOpenAICompatible({
    name: 'hosted',
    baseURL: env.AGENT_BASE_URL,
    apiKey: env.AGENT_API_KEY,
    supportsStructuredOutputs: true,
  });
  return { model: hosted.chatModel(env.AGENT_MODEL), label: `openai-compatible:${env.AGENT_MODEL}` };
}

/**
 * The judge for `aiqa agents judge`: the same provider as the agents, with AGENT_JUDGE_MODEL when it
 * is set. Thinking follows AGENT_JUDGE_THINK when it is set and AGENT_THINK otherwise, so a qwen3 judge
 * can reason before it scores, or answer straight away where a CPU makes every thought take minutes.
 */
export function chooseJudge(env: AgentModelEnv): ModelChoice {
  const think = env.AGENT_JUDGE_THINK ?? env.AGENT_THINK;
  if (!env.AGENT_JUDGE_MODEL) return chooseModel({ ...env, AGENT_THINK: think });
  return chooseModel({ ...env, AGENT_MODEL: env.AGENT_JUDGE_MODEL, AGENT_THINK: think });
}
