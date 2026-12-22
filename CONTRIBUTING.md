# Contributing

How to work in this repository: set-up, the checks a change must pass, and the coding standards the
specs follow. The [architecture](docs/architecture.md) explains how the parts fit; the
[decision records](docs/adr/README.md) explain why.

## Set-up

```bash
nvm use                      # Node 24 LTS, from .nvmrc
npx pnpm install             # pnpm 10
npx pnpm exec playwright install chromium firefox webkit
cp .env.example .env         # nothing in it is required; AI stays off until you switch it on
npx pnpm test:unit           # about 15 seconds, no browser, no network
```

Open the folder in VS Code and accept the recommended extensions (`.vscode/extensions.json`): Playwright
Test, ESLint, Prettier, Vitest. Formatting and lint fixes then happen on save, the same way the
pre-commit hook and CI apply them. If something does not install or start, see
[troubleshooting](docs/troubleshooting.md).

## Making a change

1. Branch from `main`: `feat/...`, `fix/...`, `docs/...`, `chore/...`.
2. Write the test first when you change behaviour; a bug fix starts with a test that fails.
3. Run what CI runs, before you push:

   ```bash
   npx pnpm typecheck
   npx pnpm lint                 # 0 errors and 0 warnings: a warning is treated as a failure to fix
   npx pnpm test:unit
   npx pnpm exec prettier --check .
   ```

   plus the suite you touched (`test:ui`, `test:api`, `test:data` with `stack:up`, `test:web`).

4. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/)
   (`feat: ...`, `fix: ...`), checked by commitlint in the `commit-msg` hook. The `pre-commit` hook runs
   ESLint and Prettier on staged files only.
5. A change in direction (a new tool, a new layer, dropping a practice) gets an ADR in `docs/adr/`,
   numbered next, with the options that were rejected and why.
6. Update `docs/STATUS.md` with what ran, where and the result. Claims without a run do not go in.

Versions live in one place, the catalog in `pnpm-workspace.yaml`; packages refer to `catalog:`. Every
new dependency must pass the licence gate (`pnpm security:licences`): open-source licences only. It also
needs an entry in the [dependency guide](docs/dependency-guide.md) saying why it is here; `pnpm deps:guide`
fails until it has one.

## Coding standards for specs

These are what review checks, and most are enforced by ESLint (`eslint.config.mjs`).

**Locators**, in this order: `getByRole` with a name, `getByLabel`, `getByPlaceholder`, `getByText`,
`getByTestId`; CSS only when nothing user-facing identifies the element; XPath never in a suite (it is
in `tests/locators/xpath.spec.ts` to show why). Locators are defined once, in a page object or
component, and given a `.describe()` so reports and traces name them.

**Waiting.** Web-first assertions (`await expect(locator).toHaveText(...)`) and actions wait by
themselves. No `waitForTimeout`, no sleeps, no `isVisible()` checks in `if`. Wait for a condition you
can name: a response (`waitForResponse`), a URL, a state of the page, or `expect.poll` for something
outside it.

**Assertions.** Every test asserts (lint fails one that does not). Assert what a user would see, in
the test, not in page objects (except "the page has loaded"). One behaviour per test; `test.step` for
the parts of a longer journey. No assertions inside `if`: split the cases instead.

**Structure.** Specs import `test` and `expect` from `src/fixtures`, never from `@playwright/test`,
so they get the page objects, healing and checks. Page objects hold locators and actions; flows hold
journeys over several pages; components hold repeated parts of a page. Shared set-up is a fixture,
not `beforeEach`: it is created only when asked for and cleaned up even when the test fails.

**Independence.** Any test runs alone, in any order, in parallel (`pnpm test:shuffle` checks).
Data is created per test with a seed (`AIQA_SEED` replays a failure); nothing depends on a record
another test made. A resource that cannot take two writers gets a test lock, not `serial` mode.

**Targets.** Specs name the demo site they need (`test.use({ targetName })`); a site that is down
skips its specs instead of failing them. Load and security scans are aimed only at our own order
service and web app, never at a public demo site.

**Titles** say what the user gets, in plain words: "a locked-out user is refused with a reason", not
"test login 3".

**TypeScript.** Strict mode; no `any` without a comment saying why; zod at every boundary where data
comes from outside (environment, files, HTTP, model output).

## Adding things

- **A spec**: next to the ones like it (`tests/features`, `tests/journeys`, `tests/locators`). If it
  shows a Playwright feature, add a row to the [coverage matrix](docs/coverage-matrix.md).
- **A page object**: `src/pages/<site>/`, extending `BasePage`; register it as a fixture.
- **A package**: `packages/<name>` with its own README, added to the Dockerfiles that list every
  manifest (`infrastructure/docker/Dockerfile`, `apps/*/Dockerfile`) and to the README's package table.
- **An interview question**: `packages/interview-learning/src/bank.ts`; its unit test checks every
  file it points at exists.
- **A lab**: `packages/examples/labs/NN-name/` with `exercise.spec.ts` (broken) and `solution.spec.ts`.
- **A docs page**: plain English, no sentence over 30 words; `pnpm docs:plain` checks every page in
  `docs/` (older pages have an allowance in `scripts/learning/plain-english-baseline.json` that may only
  shrink), and chapters on the template also pass `pnpm learning:writing`.

## How to extend the platform

Each recipe lists the files to touch, in order, and the check that proves it works. Read the
[architecture](docs/architecture.md) first; the patterns named here are explained there.

### Add an adapter (a model provider, a store, a healing strategy)

The engines depend on small interfaces and a factory picks the implementation, so an adapter is a new
class and one line in a factory, with no change to the engine.

| Adapter          | Interface                                                                       | Register in                                                 | Prove it with                                              |
| ---------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| Model provider   | `LlmProvider` (`packages/ai-engine/src/provider.ts`)                            | `packages/ai-engine/src/providers/factory.ts`               | the provider tests that the fake and Ollama pass           |
| Store            | the repository interface in `store/repository.ts` (healing or reporting engine) | that engine's `store/factory.ts`                            | the shared store contract tests                            |
| Healing strategy | `HealingStrategy` (`packages/self-healing-engine/src/strategies.ts`)            | `defaultStrategies()` in the same file, in the order to try | a unit test with a saved fingerprint; `pnpm test:mutation` |

### Add a detector (a triage rule, a review rule, a flaky signal)

- **Triage rule:** `packages/ai-agents/src/triage/rules.ts`. Add a labelled case for it in
  `packages/ai-agents/src/triage/cases.ts`, and a boundary test in `tests/triage-rules.test.ts`.
  Run `pnpm aiqa agents eval triage`: the accuracy must not drop.
- **Review rule:** `packages/ai-agents/src/review/rules.ts`, with an id, the CONTRIBUTING section it
  enforces and a message that says what to do instead; a test with one spec that breaks it and one
  that does not.
- **Flaky signal:** `detectFlaky()` in `packages/reporting-engine/src/analysis.ts`, tested with a
  hand-built run history.

### Add an agent

1. `packages/ai-agents/src/<name>/agent.ts`: the rules first, then the model through `askModel()`
   with a zod schema for its output, and a check of that output against the input.
2. Its tools, read-only unless a person approves: `packages/ai-agents/src/tools.ts`.
3. Labelled cases and a gate in `packages/ai-agents/src/evals/index.ts` (`AGENT_EVALS`); a judged
   rubric in `evals/quality.ts` if it writes prose.
4. A command in `packages/cli/src/bin.ts` (`aiqa agents <name>`), and an MCP tool if other clients
   should reach it.
5. Unit tests with a mock model; then `pnpm aiqa agents eval <name>` with a real one.

### Add a report type

The run history is the source; a report reads it and writes a file. Read runs with `loadRuns()`,
build the output next to `dashboard.ts` and `pdf.ts` in `packages/reporting-engine/src`, add a
format to `aiqa report`, and test it with a stored run fixture. A report that a CI system should
show also needs a publish step in each pipeline (see the next recipe).

### Add a CI provider

Copy the stages of an existing pipeline (`.github/workflows/ci.yml` is the most complete), keep the
same order (install, quality, API, UI, data, reports), and publish JUnit so the system's own test tab
works. If it shares a machine with the others, take the machine lock first and free it first:
`node scripts/ci-lock.mjs acquire <system>-<build number>`. Document it in
`infrastructure/<system>/README.md` and in [CI/CD set-up](docs/setup/ci-cd.md).
