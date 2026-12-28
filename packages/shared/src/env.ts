// The environment variables every package reads, defined once with zod and parsed once per process.
import { z } from 'zod';
import { ConfigError } from './errors';

const flag = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

/**
 * Single source of truth for environment variables.
 * WHY zod: one schema gives the runtime check and the TypeScript type,
 * so a typo in a variable name fails at start-up instead of mid-run.
 */
export const envSchema = z.object({
  CI: z
    .string()
    .optional()
    .transform((v) => Boolean(v) && v !== 'false' && v !== '0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  HEAL_MODE: z.enum(['off', 'suggest', 'runtime']).default('suggest'),
  HEAL_THRESHOLD: z.coerce.number().min(0).max(1).default(0.75),
  AI_ENABLED: flag.default(false),
  OLLAMA_URL: z.url().default('http://127.0.0.1:11434'),
  OLLAMA_MODEL: z.string().min(1).default('qwen2.5-coder:7b'),
  // Generous by default: the first call loads the model into memory, which is slow on a CPU.
  OLLAMA_TIMEOUT_MS: z.coerce.number().int().positive().default(180_000),
  // Agents (packages/ai-agents). "auto" = Ollama when AI_ENABLED, otherwise rules only.
  // "openai-compatible" reaches any hosted or local server that speaks the OpenAI chat API. openai,
  // azure-openai, anthropic, gemini, openrouter, groq, huggingface, deepseek and qwen are the hosted providers (Phase 12, I6): each needs its own key
  // below and AGENT_MODEL, and is never chosen by "auto". CI never sets one.
  AGENT_PROVIDER: z
    .enum([
      'auto',
      'off',
      'ollama',
      'openai-compatible',
      'openai',
      'azure-openai',
      'anthropic',
      'gemini',
      'openrouter',
      'groq',
      'huggingface',
      'deepseek',
      'qwen',
    ])
    .default('auto'),
  OPENAI_API_KEY: z.string().min(1).optional(),
  // Azure OpenAI: the resource's endpoint (https://<resource>.openai.azure.com) and its key; AGENT_MODEL
  // is the deployment's name.
  AZURE_OPENAI_ENDPOINT: z.url().optional(),
  AZURE_OPENAI_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  // Hugging Face Inference Providers (a user access token with the inference permission).
  HF_TOKEN: z.string().min(1).optional(),
  DEEPSEEK_API_KEY: z.string().min(1).optional(),
  // Qwen through Alibaba Cloud Model Studio: the key and the region's compatible-mode URL, which holds
  // the workspace id (https://<workspace>.<region>.maas.aliyuncs.com/compatible-mode/v1).
  DASHSCOPE_API_KEY: z.string().min(1).optional(),
  DASHSCOPE_BASE_URL: z.url().optional(),
  // How long one request to a hosted provider may take before it is cut off (and retried).
  AGENT_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  // The price of a model the price list does not have, in USD per million tokens: "input,output".
  AGENT_PRICE_PER_MTOK: z
    .string()
    .regex(/^\d+(?:\.\d+)?,\d+(?:\.\d+)?$/, 'two numbers, input and output: 2.5,10')
    .optional(),
  AGENT_MODEL: z.string().min(1).optional(),
  // The model that scores agents' prose in `aiqa agents judge`; default AGENT_MODEL. A different one
  // from the model under test avoids a model grading its own writing.
  AGENT_JUDGE_MODEL: z.string().min(1).optional(),
  AGENT_BASE_URL: z.url().optional(),
  AGENT_API_KEY: z.string().min(1).optional(),
  // Thinking models (qwen3) reason before answering. Unset = the model's default; false = answer
  // straight away, much faster on a CPU.
  AGENT_THINK: flag.optional(),
  // Thinking for the judge alone (AGENT_JUDGE_MODEL). Unset = as AGENT_THINK. A qwen3 judge that thinks
  // spends minutes on each score on a CPU; the judge calibration still shows whether it can score.
  AGENT_JUDGE_THINK: flag.optional(),
  // How many tokens an Ollama model reads and writes in one request. A longer prompt loses its start,
  // where the instructions are, and Ollama reports no error. More tokens need more memory.
  AGENT_CONTEXT_TOKENS: z.coerce.number().int().min(2048).default(8192),
  // A folder that keeps each model answer, keyed by the model, the agent and the exact prompt, so the
  // same request is not asked twice (packages/ai-agents/src/answer-cache.ts). Unset = always ask. The
  // agents nightly sets it; nothing else should, since a kept answer hides a change in the model.
  AGENT_ANSWER_CACHE: z.string().min(1).optional(),
  AGENT_MAX_TOOL_CALLS: z.coerce.number().int().min(0).max(30).default(6),
  // How long one model answer may take. A 7B model on CPU needs minutes for a plan or a spec.
  AGENT_TIMEOUT_MS: z.coerce.number().int().positive().default(900_000),
  // Retrieval over the repository's knowledge (packages/rag-engine, ADR 0020). Off by default: agents
  // and the MCP server use it only when RAG_ENABLED is true. `aiqa rag …` works either way, and
  // builds a keyword-only index when AI is off or the embedding model does not answer.
  RAG_ENABLED: flag.default(false),
  RAG_EMBED_MODEL: z.string().min(1).default('all-minilm'),
  // Where the index lives: Node's SQLite file in .aiqa/rag (default), memory (tests), or pgvector.
  RAG_STORE: z.enum(['sqlite', 'memory', 'pgvector']).default('sqlite'),
  // The Postgres database for RAG_STORE=pgvector (the Docker stack's rag-db, or the cluster's).
  RAG_DATABASE_URL: z.string().url().optional(),
  // Chunks given to a model per question: enough to answer, few enough for a CPU's context.
  RAG_TOP_K: z.coerce.number().int().min(1).max(20).default(6),
  // Largest chunk in characters; R0 compared 800, 1500 and 2500 (ADR 0020). 800 fits all-minilm's
  // 256-token input, so the whole chunk is in its vector.
  RAG_CHUNK_SIZE: z.coerce.number().int().min(200).max(8000).default(800),
  // `rag ask` says "not in the docs" without asking the model when the best vector match is below
  // this cosine similarity. Low on purpose: it stops only clear misses; `rag eval --answers` prints
  // the similarities of answerable and unanswerable questions, to tune it on the laptop.
  RAG_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.3),
  // The cross-encoder `--rerank model` downloads to .aiqa/rag/models on first use (Phase 11, A5). It
  // must be an ONNX reranker on the Hugging Face hub; bge-reranker-base is the plan's choice (MIT).
  RAG_RERANK_MODEL: z.string().min(1).default('Xenova/bge-reranker-base'),
  // Which agents get the retrieve tool when RAG_ENABLED is true: all, none, or a comma list of
  // triage, generator, planner, healing-review. The default is the A/B's verdict on the laptop
  // (14 Dec): Triage and the Generator gained nothing from it, so they run without it.
  RAG_AGENTS: z.string().default('planner,healing-review'),
  // Tracker knowledge in the index (Phase 12, I2): a comma list of jira, confluence, wiki. Empty by
  // default, so the index the evaluation measures does not change until a source is named. `aiqa rag
  // sync` fetches them; `rag index` reads only what was fetched.
  RAG_SOURCES: z.string().default(''),
  // The Jira issues to index, as JQL (for example: project = SHOP AND statusCategory != Done).
  RAG_JIRA_JQL: z.string().min(1).optional(),
  // The Confluence spaces to index, as a comma list of space keys. Uses the Jira site and token.
  RAG_CONFLUENCE_SPACES: z.string().min(1).optional(),
  // The wiki to clone; defaults to the GitHub Wiki of this repository's origin.
  RAG_WIKI_URL: z.string().min(1).optional(),
  // Integrations (packages/integrations, Phase 12). Each one is off until its variables are set, and
  // only the hosts in these URLs can be reached. Real values go in CI secrets or your shell.
  // Jira Cloud: the site (https://your-site.atlassian.net), the account's e-mail and an API token.
  JIRA_BASE_URL: z.url().optional(),
  JIRA_EMAIL: z.email().optional(),
  JIRA_API_TOKEN: z.string().min(1).optional(),
  // Azure Boards: the organisation and project (https://dev.azure.com/your-org/your-project) and a
  // personal access token with Work Items read and write.
  AZURE_BOARDS_URL: z.url().optional(),
  AZURE_BOARDS_TOKEN: z.string().min(1).optional(),
  // TestRail: the instance (https://your-company.testrail.io), the user's e-mail and an API key.
  TESTRAIL_URL: z.url().optional(),
  TESTRAIL_USER: z.email().optional(),
  TESTRAIL_API_KEY: z.string().min(1).optional(),
  // Xray Cloud: an API key's client id and secret (Jira > Apps > Xray > API Keys). The URL is for the
  // replay server and Xray's regional endpoints; it defaults to https://xray.cloud.getxray.app.
  XRAY_CLIENT_ID: z.string().min(1).optional(),
  XRAY_CLIENT_SECRET: z.string().min(1).optional(),
  XRAY_URL: z.url().optional(),
  // Zephyr Scale Cloud: an API access token. The URL defaults to
  // https://api.zephyrscale.smartbear.com/v2 (the EU instance is https://eu.api.zephyrscale.smartbear.com/v2).
  ZEPHYR_API_TOKEN: z.string().min(1).optional(),
  ZEPHYR_URL: z.url().optional(),
  // Incoming webhooks. The URL is the secret: anyone holding it can post to the channel.
  SLACK_WEBHOOK_URL: z.url().optional(),
  TEAMS_WEBHOOK_URL: z.url().optional(),
  // Run notifications by e-mail (`aiqa notify`): on when NOTIFY_EMAIL_TO is set (addresses, comma
  // separated). SMTP_URL and MAIL_FROM are the web app's; SMTP_URL defaults to the stack's Mailpit.
  NOTIFY_EMAIL_TO: z.string().min(3).optional(),
  SMTP_URL: z
    .string()
    .regex(/^smtps?:\/\//, 'must be an smtp:// or smtps:// URL')
    .optional(),
  MAIL_FROM: z.string().min(3).optional(),
});

export type Env = z.infer<typeof envSchema>;
export type HealMode = Env['HEAL_MODE'];

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}

let cached: Env | undefined;

/** Parsed once per process. Config is the one place a module-level singleton is safe. */
export function loadEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

export function resetEnvCache(): void {
  cached = undefined;
}
