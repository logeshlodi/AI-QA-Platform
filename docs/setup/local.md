# Local set-up

Everything that needs only Node and a browser: the UI, API, visual, accessibility and performance
suites, the reports, the CLI and the agents. [Installation](installation.md) comes first.

## Settings

Copy the example settings once; nothing in them is required, and AI stays off until you turn it on:

```bash
cp .env.example .env        # Windows cmd: copy .env.example .env
```

| Setting                            | What it does                                                                            | Default                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `LOG_LEVEL`                        | how much the framework logs: `fatal` to `trace`, or `silent`                            | `info`                                                |
| `HEAL_MODE`                        | self-healing: `off`, `suggest` (report only) or `runtime` (use the heal during the run) | `suggest`                                             |
| `HEAL_THRESHOLD`                   | how sure a heal must be, 0 to 1                                                         | `0.75`                                                |
| `AI_ENABLED`                       | turn the local model on for the AI features                                             | `false`                                               |
| `OLLAMA_URL`, `OLLAMA_MODEL`       | where the local model runs and which one                                                | `http://127.0.0.1:11434`, `qwen2.5-coder:7b`          |
| `AGENT_MODEL`, `AGENT_JUDGE_MODEL` | the agents' model, and the model that judges their writing                              | the Ollama model; the judge defaults to `AGENT_MODEL` |

The settings are checked when a run starts (zod, in `packages/shared/src/env.ts`): a wrong value
stops the run with a message, rather than half-working.

## The suites

| Command                    | What runs                                                      | Needs          |
| -------------------------- | -------------------------------------------------------------- | -------------- |
| `npx pnpm test:unit`       | engines, agents, CLI, scripts (Vitest)                         | nothing        |
| `npx pnpm test:smoke`      | SauceDemo smoke on every browser and device project            | internet       |
| `npx pnpm test:ui`         | journeys, locator and feature labs, healing, visual            | internet       |
| `npx pnpm test:api`        | REST, GraphQL and SOAP against public APIs                     | internet       |
| `npx pnpm test:perf`       | Web Vitals, page weight, a slow-phone run, a memory-leak check | internet       |
| `npx pnpm test:lighthouse` | a Lighthouse audit of the login page                           | internet       |
| `npx pnpm test:chrome`     | the smoke in your installed Chrome (`test:edge` for Edge)      | Chrome or Edge |
| `npx pnpm test:shuffle`    | Chromium in a random order, printing the seed to replay it     | internet       |

## The reports

```bash
npx pnpm report:html         # Playwright's report of the last run
npx pnpm report:dashboard    # run history: pass rate and duration trends, flaky tests, failures
npx pnpm report:pdf          # the same as a PDF, in .aiqa/reports
npx pnpm aiqa history        # recorded runs in the terminal; `aiqa flaky` for the flaky list
```

Every run is kept in `.aiqa/history` (SQLite, or JSON where SQLite is not available), so trends build
up from your second run onwards.

## The AI features (optional)

The AI features use a model that runs on your own machine, so nothing leaves it:

1. Install [Ollama](https://ollama.com/download) and pull a model: `ollama pull qwen2.5-coder:7b`.
2. In `.env`: `AI_ENABLED=true`. The `aiqa` commands read `.env` from the repository's root; a
   variable already set in your shell wins, so `$env:AI_ENABLED="false"` (PowerShell) turns AI off for
   one window.
3. Try an agent: `npx pnpm aiqa agents triage` explains the last run's failures.

Without a model every agent still answers from its rules; the model only adds to them. On a laptop
CPU a 7B model takes about 40 seconds per call.

Next: [Docker](docker.md) for the order service, databases and messaging.
