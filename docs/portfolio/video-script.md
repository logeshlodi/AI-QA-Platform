# Demo video script

A 7 to 9 minute recording built from the five [demo scenarios](../demo-scenarios.md), for you to
record and narrate. Each shot names what is on screen, what to run, and roughly what to say; say it in
your own words. Record at 1920 × 1080 with the terminal font at 18 pt or larger.

**Before recording:** `npx pnpm quickstart`, then `npx pnpm test:api` once so the history has a run,
and `npx pnpm stack:up` for shots 5 and 6. Close anything that shows a name, an e-mail or a token.

| #   | Time | On screen                        | Run or show                                                                                                                                           | Say                                                                                                            |
| --- | ---- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | 0:00 | The README, then the live demo   | Scroll past the badges; open the live demo's dashboard                                                                                                | What the platform is, in two sentences, and the one rule: every AI step proves itself.                         |
| 2   | 0:45 | A terminal                       | `npx pnpm aiqa agents triage --suite api`                                                                                                             | Each failure gets a label and the evidence it rests on. Rules answer first; the model only when unsure.        |
| 3   | 2:00 | The same terminal                | `npx pnpm aiqa agents feedback triage <test id> product --note "…"`, then triage again                                                                | A person's verdict is remembered, with who decided and why.                                                    |
| 4   | 2:45 | A terminal, then the page object | `npx pnpm --filter @aiqa/playwright-framework exec playwright test tests/healing --project=chromium`, then `npx pnpm aiqa agents heal-review --apply` | The id changed; the healer found one clear match, logged it, and offers a one-line patch. Answer no on camera. |
| 5   | 4:15 | A terminal, then the labs folder | `npx pnpm --filter @aiqa/examples exec playwright test labs/02-brittle-locator --project=exercise`, then `--project=solution`                         | A planted mistake, why it fails, and the fix side by side.                                                     |
| 6   | 5:15 | A terminal                       | `npx pnpm stack:test`                                                                                                                                 | The whole stack built, tested and torn down: what CI runs. Cut while it runs; show the pass count.             |
| 7   | 6:15 | Grafana, "Load tests (k6)"       | `npx pnpm perf:load load`                                                                                                                             | Load against our own order service, never a public site; thresholds pass or fail live.                         |
| 8   | 7:15 | The case study, then the PDF     | Open the case study's numbers; open the architecture PDF                                                                                              | Every number names its source; what is not measured yet says so.                                               |
| 9   | 8:00 | The README                       | —                                                                                                                                                     | Where to find the code, the demo and the blog posts. Thank the viewer.                                         |

**After recording:** `npx pnpm stack:down`, and `git checkout -- .` if you said yes to a patch.

**Edit:** cut the waiting in shots 6 and 7 to a few seconds each, and add captions for the commands.
Upload where you choose, then add the link to the README (sprint P5 of the plan links it from there).
