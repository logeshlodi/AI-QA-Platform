# Sample outputs

What the platform produces, so you can see it before running anything. Every file here is written by
`pnpm samples` from the web app's fixed fixture set (recorded runs, heals and an orchestrated run
against [SauceDemo](https://www.saucedemo.com), from `apps/web/tests/fixtures/seed.ts`) or from a
rules-only command. No model, browser or private data is involved, and `pnpm samples:check` fails CI
if a token, a private e-mail address, a private host or a path on someone's machine gets in. Do not
edit these files by hand: change the fixture set or the command, then run `pnpm samples` again.

| File                                              | What it shows                                                                                                 | Made by                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `run-history.md`                                  | Every recorded run, newest first: suite, tests, passed, failed, flaky, pass rate, duration                    | `pnpm aiqa history`                                         |
| `flaky-tests.json`                                | Tests that passed only on a retry or flipped between runs, most suspect first, with their score               | `pnpm aiqa flaky`                                           |
| `failure-analysis.json`                           | Each failed test with the triage rules' verdict and why; one error carries planted instructions, read as data | The triage agent's rules path (no model)                    |
| `heal-decisions.json`                             | The heal audit: each broken locator, the strategy that found a replacement, its score, and healed or refused  | The self-healing engine's audit (`/heals`)                  |
| `kpis.json`                                       | The dashboard's KPI figures for the same history: pass rate per pipeline, suite durations, failure categories | The web app's `/kpis` page                                  |
| `test-data.json`                                  | A small, consistent shop (customers, products, orders) from seed 42; `AIQA_SEED=42` replays it                | `pnpm aiqa data shop --seed 42`                             |
| `automate-read-back.md`                           | A manual test case read back step by step, with what each step should assert, before any code is generated    | `pnpm aiqa automate docs/examples/testcases/add-to-cart.md` |
| `orchestrated-run/requirement.md`                 | One story taken through the requirement agent: its conditions and the question it has for the product owner   | `pnpm aiqa orchestrate --story ...`, step 1                 |
| `orchestrated-run/plan.md`                        | The planner's scenarios for that story, each tied to a condition                                              | Step 2                                                      |
| `orchestrated-run/report.md`                      | The run reporter's summary after the generated spec ran                                                       | Step 8                                                      |
| `orchestrated-run/release-note.md`                | The release agent's go or no-go note; shipping stays a person's decision                                      | Step 9                                                      |
| `orchestrated-run/steps.jsonl`                    | The run's log: each of the nine steps with its status, time taken and one-line summary                        | Every step                                                  |
| `orchestrated-run/bugs/sort-high-to-low-wrong.md` | The bug agent's report for the failure triage called a product bug                                            | Step 6                                                      |

Generated specs are not copied here: they live with the suite they belong to, in
[`packages/playwright-framework/tests/generated/`](../../packages/playwright-framework/tests/generated),
and run on every push like any other spec.
