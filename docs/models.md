# Models: which part uses which, and how to change it

Every AI feature in the platform is off until you turn it on, and works without a model by its rules.
Nothing here is needed in CI: CI never calls a model (ADR 0014) and uses recorded or written answers
only, so no key and no cost is involved unless you set one on your own machine.

## Which part uses which model

| Part                                                                                                                                        | Default model                                                                           | Change it with                                                                         | Hosted providers?  |
| ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------ |
| The agents (`aiqa agents …`, `aiqa automate`, `aiqa orchestrate`), the MCP server, the web app's chat and docs answers, `langgraph-compare` | none (rules only); with `AI_ENABLED=true`, Ollama's `OLLAMA_MODEL` (`qwen2.5-coder:7b`) | `AGENT_PROVIDER` and `AGENT_MODEL`; `AGENT_THINK=false` for a qwen3 model on a CPU     | yes, all below     |
| The judge that scores the agents' writing (`aiqa agents judge`)                                                                             | `AGENT_MODEL`                                                                           | `AGENT_JUDGE_MODEL`, `AGENT_JUDGE_THINK`                                               | yes, same provider |
| The agents nightly (Jenkins, `Jenkinsfile.agents-nightly`)                                                                                  | `qwen2.5-coder:7b` under test, `qwen3:8b` as judge, on Ollama                           | the job's `AGENT_MODEL` and `AGENT_JUDGE_MODEL` parameters                             | no (laptop Ollama) |
| Self-healing's tie-breaker, AI test data, `aiqa rag search --rewrite`, `rag ask`, `rag eval` answers                                        | Ollama's `OLLAMA_MODEL` when `AI_ENABLED=true`                                          | `OLLAMA_MODEL`, `OLLAMA_URL`, `OLLAMA_TIMEOUT_MS` (`@aiqa/ai-engine`)                  | no, Ollama only    |
| Search embeddings (`aiqa rag index`)                                                                                                        | `all-minilm` on Ollama; keyword-only when it does not answer                            | `RAG_EMBED_MODEL`                                                                      | no                 |
| The reranker (`--rerank model`)                                                                                                             | `Xenova/bge-reranker-base`, run locally through transformers.js                         | `RAG_RERANK_MODEL` (an ONNX reranker on the Hugging Face hub)                          | no                 |
| The coding assistants (Claude Code, Codex, GitHub Copilot, and the others below)                                                            | whatever each assistant is set to                                                       | each assistant's own model setting; the repository gives them instructions, not models | not through `.env` |

## The agents' providers

Set `AGENT_PROVIDER` and `AGENT_MODEL` in `.env`, with the key the table names. `auto` (the default) is
Ollama when `AI_ENABLED=true` and rules only otherwise; it never picks a hosted provider. A provider
whose key is missing stops with a message that names the setting.

| Provider                    | `AGENT_PROVIDER`    | Settings                                                                         | Answer format                                  |
| --------------------------- | ------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------- |
| Ollama (local, free)        | `ollama` or `auto`  | `OLLAMA_URL`, `AGENT_MODEL` or `OLLAMA_MODEL`                                    | the model's own                                |
| Any OpenAI-compatible       | `openai-compatible` | `AGENT_BASE_URL`, `AGENT_API_KEY`                                                | JSON schema                                    |
| OpenAI                      | `openai`            | `OPENAI_API_KEY`                                                                 | JSON schema                                    |
| Azure OpenAI                | `azure-openai`      | `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`; `AGENT_MODEL` is the deployment | JSON schema                                    |
| Anthropic (Claude)          | `anthropic`         | `ANTHROPIC_API_KEY`                                                              | JSON schema; temperature left out              |
| Google Gemini               | `gemini`            | `GEMINI_API_KEY`                                                                 | JSON schema                                    |
| OpenRouter                  | `openrouter`        | `OPENROUTER_API_KEY`; `AGENT_MODEL` like `openai/gpt-6-luna`                     | JSON schema where the routed model supports it |
| Groq                        | `groq`              | `GROQ_API_KEY`                                                                   | JSON schema where the model supports it        |
| Hugging Face                | `huggingface`       | `HF_TOKEN`; `AGENT_MODEL` like `deepseek-ai/DeepSeek-V4.1-Flash`                 | JSON schema where the provider supports it     |
| DeepSeek                    | `deepseek`          | `DEEPSEEK_API_KEY`; `AGENT_MODEL` like `deepseek-flash`                          | JSON mode, with the schema in the prompt       |
| Qwen (Alibaba Model Studio) | `qwen`              | `DASHSCOPE_API_KEY`, `DASHSCOPE_BASE_URL` (your region's compatible-mode URL)    | JSON mode, with the schema in the prompt       |

Every hosted call goes to the vendor's own OpenAI-compatible chat API (no vendor SDK), masks personal
data first, retries a rate limit or a server error with backoff, and is cut off after
`AGENT_REQUEST_TIMEOUT_MS`. Whatever the format, the answer is checked against the agent's schema,
and an agent falls back to its rules when it does not fit. Free tiers and their limits change often:
check the vendor's own pricing page before you count on one.

### What a call costs

Each line of `.aiqa/agents/runs.jsonl` has `costUsd` when the model is on the price list in
`packages/ai-agents/src/providers/prices.ts` (read from the vendors' pricing pages on the date at its
top) or priced with `AGENT_PRICE_PER_MTOK=<input>,<output>` (USD per million tokens). A local model
costs 0; any other model has no cost recorded rather than a guessed one.

### Changing the model, step by step

1. Get a key from the vendor and put it in `.env` (git ignores it; never commit a key).
2. Set `AGENT_PROVIDER` and `AGENT_MODEL` in the same file, as in the table, and
   `AGENT_PRICE_PER_MTOK` if the model is not on the price list.
3. Run one agent to check it, for example `pnpm aiqa agents triage --help`, then a real command; the
   run log shows the model's label and the call's tokens and cost.
4. To go back to the local model, set `AGENT_PROVIDER=auto` (or remove the line).

## Coding assistants

These are tools you work with in the repository, not model providers. The repository gives them its
instructions from `ai-kit/` (see [docs/ai-kit](ai-kit/README.md)); which model each runs is set in the
tool itself.

| Assistant      | Reads                                                               | Checked                                                     |
| -------------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| Claude Code    | `CLAUDE.md` (which points to `AGENTS.md`), `.claude/`               | generated by `pnpm ai-kit:sync`                             |
| Codex          | `AGENTS.md`, `.codex/skills/`                                       | generated by `pnpm ai-kit:sync`                             |
| GitHub Copilot | `.github/copilot-instructions.md`, `.github/instructions/`, prompts | generated by `pnpm ai-kit:sync`                             |
| OpenCode       | `AGENTS.md` (and `CLAUDE.md` where a folder has no `AGENTS.md`)     | OpenCode's instructions docs, 20 December 2026              |
| Cline          | `AGENTS.md`, and `.clinerules/` if you add one                      | Cline's rules docs, 20 December 2026                        |
| Pi             | `AGENTS.md` in the project root                                     | a third-party comparison of coding agents, 20 December 2026 |
| OpenClaw       | a personal assistant that can drive coding agents                   | not checked: how it reads a repository is not confirmed     |

GitHub Models is not on the list: GitHub retired it on 30 July 2026, so it can no longer be called.
