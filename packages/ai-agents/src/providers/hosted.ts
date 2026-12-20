// Hosted model providers behind the agents' switch (Phase 12, Sprint I6, ADR 0014): OpenAI, Azure
// OpenAI, Anthropic and Gemini, and OpenRouter, Groq, Hugging Face, DeepSeek and Qwen. Each is reached over its own HTTP API's OpenAI-compatible chat
// endpoint, through the openai-compatible adapter the repository already uses (no vendor SDK, no new
// package), with structured output (a JSON schema the vendor enforces), streaming, the AI SDK's
// retries with backoff, and a time limit on every request. A provider is used only when AGENT_PROVIDER
// names it and its key is set; "auto" stays Ollama or off. What is sent has personal data masked
// (guardrails/guard.ts treats every label here as hosted).
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { Env } from '@aiqa/shared';
import type { LanguageModel } from 'ai';

export const HOSTED_PROVIDERS = [
  'openai',
  'azure-openai',
  'anthropic',
  'gemini',
  'openrouter',
  'groq',
  'huggingface',
  'deepseek',
  'qwen',
] as const;
export type HostedProvider = (typeof HOSTED_PROVIDERS)[number];

export type HostedEnv = Partial<
  Pick<
    Env,
    | 'AGENT_MODEL'
    | 'AGENT_BASE_URL'
    | 'AGENT_API_KEY'
    | 'OPENAI_API_KEY'
    | 'AZURE_OPENAI_ENDPOINT'
    | 'AZURE_OPENAI_API_KEY'
    | 'ANTHROPIC_API_KEY'
    | 'GEMINI_API_KEY'
    | 'OPENROUTER_API_KEY'
    | 'GROQ_API_KEY'
    | 'HF_TOKEN'
    | 'DEEPSEEK_API_KEY'
    | 'DASHSCOPE_API_KEY'
    | 'DASHSCOPE_BASE_URL'
    | 'AGENT_REQUEST_TIMEOUT_MS'
  >
>;

/** A URL without the slashes at its end, read from the end (no backtracking regex). */
function withoutEndSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') end--;
  return url.slice(0, end);
}

interface ProviderSpec {
  /** The setting that holds the key, for the error that names it. */
  keyName: keyof HostedEnv;
  key: (env: HostedEnv) => string | undefined;
  baseURL: (env: HostedEnv) => string | undefined;
  /** How the key is sent: as a bearer token (the default) or in a header of the vendor's own. */
  keyHeader?: string;
  /**
   * Sampling settings the vendor refuses on its newer models (Anthropic answers 400 to a temperature
   * below 1 on Claude 4.7 and later): left out of the request rather than refused.
   */
  drop?: string[];
  /**
   * The vendor takes JSON mode but not a JSON schema: the schema goes into the prompt instead, and the
   * answer is still checked against it after it comes back.
   */
  schemaInPrompt?: boolean;
  /** The setting that holds the endpoint, when the vendor has no fixed one. */
  baseURLName?: keyof HostedEnv;
}

export const PROVIDER_SPECS: Readonly<Record<HostedProvider, ProviderSpec>> = {
  openai: {
    keyName: 'OPENAI_API_KEY',
    key: (env) => env.OPENAI_API_KEY ?? env.AGENT_API_KEY,
    baseURL: (env) => env.AGENT_BASE_URL ?? 'https://api.openai.com/v1',
  },
  'azure-openai': {
    keyName: 'AZURE_OPENAI_API_KEY',
    key: (env) => env.AZURE_OPENAI_API_KEY ?? env.AGENT_API_KEY,
    // Azure's v1 API: the same chat completions path under the resource, the deployment as the model.
    baseURL: (env) =>
      env.AZURE_OPENAI_ENDPOINT ? `${withoutEndSlashes(env.AZURE_OPENAI_ENDPOINT)}/openai/v1` : undefined,
    keyHeader: 'api-key',
  },
  anthropic: {
    keyName: 'ANTHROPIC_API_KEY',
    key: (env) => env.ANTHROPIC_API_KEY ?? env.AGENT_API_KEY,
    baseURL: () => 'https://api.anthropic.com/v1',
    drop: ['temperature', 'top_p'],
  },
  gemini: {
    keyName: 'GEMINI_API_KEY',
    key: (env) => env.GEMINI_API_KEY ?? env.AGENT_API_KEY,
    baseURL: () => 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
  // One key for many vendors' models (AGENT_MODEL like openai/gpt-6-luna); structured output where
  // the routed model supports it.
  openrouter: {
    keyName: 'OPENROUTER_API_KEY',
    key: (env) => env.OPENROUTER_API_KEY ?? env.AGENT_API_KEY,
    baseURL: () => 'https://openrouter.ai/api/v1',
  },
  groq: {
    keyName: 'GROQ_API_KEY',
    key: (env) => env.GROQ_API_KEY ?? env.AGENT_API_KEY,
    baseURL: () => 'https://api.groq.com/openai/v1',
  },
  // Hugging Face's router to its inference providers (AGENT_MODEL like deepseek-ai/DeepSeek-V4.1-Flash).
  huggingface: {
    keyName: 'HF_TOKEN',
    key: (env) => env.HF_TOKEN ?? env.AGENT_API_KEY,
    baseURL: () => 'https://router.huggingface.co/v1',
  },
  deepseek: {
    keyName: 'DEEPSEEK_API_KEY',
    key: (env) => env.DEEPSEEK_API_KEY ?? env.AGENT_API_KEY,
    baseURL: () => 'https://api.deepseek.com',
    schemaInPrompt: true,
  },
  qwen: {
    keyName: 'DASHSCOPE_API_KEY',
    key: (env) => env.DASHSCOPE_API_KEY ?? env.AGENT_API_KEY,
    baseURL: (env) => (env.DASHSCOPE_BASE_URL ? withoutEndSlashes(env.DASHSCOPE_BASE_URL) : undefined),
    baseURLName: 'DASHSCOPE_BASE_URL',
    schemaInPrompt: true,
  },
};

export const isHostedProvider = (value: string): value is HostedProvider =>
  (HOSTED_PROVIDERS as readonly string[]).includes(value);

/**
 * A fetch that gives each request its own time limit (on top of the run's), and leaves out the body
 * fields a vendor refuses. A request cut off by the limit fails as a timeout, which the AI SDK retries.
 */
export function hostedFetch(options: {
  timeoutMs: number;
  drop?: string[];
  schemaInPrompt?: boolean;
  fetch?: typeof fetch;
}): typeof fetch {
  const base = options.fetch ?? fetch;
  return async (input, init) => {
    let body = init?.body;
    if ((options.drop?.length || options.schemaInPrompt) && typeof body === 'string') {
      const json = JSON.parse(body) as Record<string, unknown>;
      for (const field of options.drop ?? []) delete json[field];
      if (options.schemaInPrompt) schemaToPrompt(json);
      body = JSON.stringify(json);
    }
    const limit = AbortSignal.timeout(options.timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, limit]) : limit;
    return base(input, { ...init, body, signal });
  };
}

interface ChatBody {
  response_format?: { type?: string; json_schema?: { schema?: unknown } };
  messages?: { role: string; content: unknown }[];
}

/** A JSON-schema request as JSON mode with the schema in a system message (JSON mode needs "JSON" said). */
function schemaToPrompt(json: Record<string, unknown>): void {
  const body = json as ChatBody;
  const schema =
    body.response_format?.type === 'json_schema' ? body.response_format.json_schema?.schema : undefined;
  if (!schema) return;
  body.response_format = { type: 'json_object' };
  const note = {
    role: 'system',
    content: `Answer with one JSON object, and nothing else, that matches this JSON schema:\n${JSON.stringify(schema)}`,
  };
  body.messages = [...(body.messages ?? []), note];
}

/** The language model for a hosted provider, with its label. Throws on a missing key, endpoint or model. */
export function hostedModel(
  provider: HostedProvider,
  env: HostedEnv,
  options: { fetch?: typeof fetch } = {},
): { model: LanguageModel; label: string } {
  const spec = PROVIDER_SPECS[provider];
  const key = spec.key(env);
  if (!key) throw new Error(`AGENT_PROVIDER=${provider} needs ${spec.keyName} in .env.`);
  const baseURL = spec.baseURL(env);
  if (!baseURL)
    throw new Error(
      `AGENT_PROVIDER=${provider} needs ${spec.baseURLName ?? 'AZURE_OPENAI_ENDPOINT'} in .env.`,
    );
  if (!env.AGENT_MODEL)
    throw new Error(
      `AGENT_PROVIDER=${provider} needs AGENT_MODEL${provider === 'azure-openai' ? ' (the deployment name)' : ''}.`,
    );
  const client = createOpenAICompatible({
    name: provider,
    baseURL,
    ...(spec.keyHeader ? { headers: { [spec.keyHeader]: key } } : { apiKey: key }),
    supportsStructuredOutputs: true,
    includeUsage: true,
    fetch: hostedFetch({
      timeoutMs: env.AGENT_REQUEST_TIMEOUT_MS ?? 120_000,
      ...(spec.drop ? { drop: spec.drop } : {}),
      ...(spec.schemaInPrompt ? { schemaInPrompt: true } : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
    }),
  });
  return { model: client.chatModel(env.AGENT_MODEL), label: `${provider}:${env.AGENT_MODEL}` };
}
