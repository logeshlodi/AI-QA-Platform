# Demo scenarios

Five demos that can be repeated on any machine, each with what to prepare, what to run, what you
should see, and how to put things back. The [walkthrough](walkthrough.md) is the ten-minute talk
track built from them, with the decisions behind each and the questions people ask.

Commands run from the repository root after `npx pnpm quickstart` (see [installation](setup/installation.md)).

| #   | Scenario                              | Shows                                               | Needs    | Time  |
| --- | ------------------------------------- | --------------------------------------------------- | -------- | ----- |
| 1   | A failed run, triaged                 | rules-first triage, evidence, learning from people  | internet | 3 min |
| 2   | A broken locator, healed and reviewed | self-healing, audit trail, a patch a person accepts | internet | 3 min |
| 3   | Planted mistakes, found and explained | the eight classic automation mistakes, side by side | internet | 3 min |
| 4   | The full pipeline, start to finish    | the whole stack built, tested and torn down         | Docker   | 6 min |
| 5   | A load test, watched live in Grafana  | k6 against the order service, SLOs, live metrics    | Docker   | 5 min |

## 1. A failed run, triaged

**Prepare:** `npx pnpm test:api` once, so the run history has a run. Any suite with a failure works
better: the triage has something to explain.

**Run:**

```bash
npx pnpm aiqa agents triage --suite api
npx pnpm aiqa agents feedback triage <test id> product --note "price rounding changed, BUG-311"
npx pnpm aiqa agents triage --suite api
```

**You should see:** each failure labelled product, test, environment or flaky, with the evidence it
rests on and a next step. After the feedback, the same failure is answered from your decision, naming
who decided and why.

**Reset:** nothing to undo; feedback is kept in `.aiqa/agents` (delete the folder to forget it).

## 2. A broken locator, healed and reviewed

**Run:**

```bash
npx pnpm --filter @aiqa/playwright-framework exec playwright test tests/healing --project=chromium
npx pnpm aiqa agents heal-review --apply
```

**You should see:** a test that would have failed on a changed id passes, its heal report (strategy,
score, the runner-up), then a one-line page-object patch and a yes or no prompt.

**Reset:** answer no, or `git checkout -- .` if you said yes. A declined fix is never offered again.

## 3. Planted mistakes, found and explained

Eight labs in `packages/examples/labs`, each a spec with one classic mistake (a hard wait, a brittle
locator, strict mode, a missing `await`, shared state, a late route, API chaining, trusting a JWT
without checking it) and a fixed version.

**Run:**

```bash
npx pnpm --filter @aiqa/examples exec playwright test labs/02-brittle-locator --project=exercise
npx pnpm --filter @aiqa/examples exec playwright test labs/02-brittle-locator --project=solution
```

**You should see:** the exercise fail for the reason its README describes, and the solution pass.
Read `labs/02-brittle-locator/README.md` between the two runs.

**Reset:** nothing to undo.

## 4. The full pipeline, start to finish

**Run:**

```bash
npx pnpm stack:test
```

**You should see:** the order service and its databases built and started, every service reported
healthy, the data and messaging suites run inside a container against them, a pass count, and the
stack stopped again: exactly what CI runs. On GitHub, the same is the "Postgres, MongoDB and Kafka
suites" job; run the whole CI workflow by hand from the Actions tab to show every job at once.

**Reset:** none needed; the command stops the stack itself.

## 5. A load test, watched live in Grafana

**Prepare:** `npx pnpm stack:up`, then open http://localhost:3000 and the "Load tests (k6)" dashboard.

**Run:**

```bash
npx pnpm perf:load load
```

**You should see:** requests per second, response times and errors rise in Grafana while k6 runs,
then k6's summary with each threshold passed or failed. The run lands in the history:
`npx pnpm aiqa perf` compares it with the usual level.

**Reset:** `npx pnpm stack:down`.

Load tests are aimed only at the order service in your own Docker stack, never at a public site.
