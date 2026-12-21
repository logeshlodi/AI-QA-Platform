# Resume section and interview stories

## For the CV

**AI-QA-Platform** (personal open-source project), github.com/logeshlodi/AI-QA-Platform

- Built a Playwright and TypeScript test platform as a pnpm monorepo (25 packages, 4 apps) covering
  UI, API, contract, data and messaging (Postgres, MongoDB, Kafka, RabbitMQ), load (k6), security,
  accessibility and mobile (Appium), run in Jenkins, Azure DevOps and GitHub Actions.
- Designed self-healing locators that heal only on one clear match, audit every heal and refusal,
  and turn heals into page-object patches that a reviewer approves.
- Built AI agents for failure triage, flaky-test diagnosis, test data, accessibility, planning, spec
  generation, API cases, bug reports and release notes, each with a rules-only path, approval before
  any write, and an eval with a gate; rules alone settle most labelled triage failures, all of them
  correctly.
- Added retrieval over the repository with cited answers (97.5% recall@5 on a 40-question golden set)
  and measured its effect per agent, turning it on only where it helped.
- Found and fixed real defects through testing, among them lost orders when Kafka's pod was killed
  (7 of 300 before the fix, 0 after) and a cursor precision bug that skipped orders.
- Published a live demo, an architecture PDF, a docs site and a case study whose figures come from
  the repository.

Check the counts against [the case study](../case-study.md) before you send the CV; they move as the
repository grows.

## Interview stories (STAR)

### A healer that could hide a bug

- **Situation:** Self-healing locators keep tests green when a selector breaks, but a healed test can
  also pass over a button that was removed on purpose.
- **Task:** Get the maintenance benefit without losing the regression signal.
- **Action:** I made the default `suggest`: the test still fails and the report names the locator
  that would have worked. A heal needs one clear match above a threshold and ahead of the runner-up;
  anything else is a recorded refusal. Heals become page-object patches a person approves.
- **Result:** No source is ever rewritten without a review, and the audit trail doubles as a record
  of how often the UI changes under the tests ([ADR 0003](../adr/0003-healing-never-rewrites-source.md)).

### Seven lost orders

- **Situation:** The order service confirms orders through Kafka.
- **Task:** Prove that no order is lost when infrastructure fails, not just when it works.
- **Action:** I wrote a chaos check in kind: kill a pod while 300 orders arrive, then check every
  order taken was confirmed exactly once, stock adds up, and the service recovers within two minutes.
- **Result:** Killing Kafka lost 7 of 300 orders because the broker kept its log inside the pod. With
  the log on a volume, the same experiment loses none, and the check runs nightly.

### When the model did not help

- **Situation:** I added retrieval so agents could answer from the project's own docs and code.
- **Task:** Show it made agents better, not just more complex.
- **Action:** I set a rule before measuring: no agent worse, and Triage and the Generator better,
  then ran the same evals with retrieval on and off.
- **Result:** No agent got worse, but Triage and the Generator gained nothing, so retrieval is on by
  default only for the two agents it helped. I would rather report that than ship a slower agent
  that only looks smarter.

### Rules before the model

- **Situation:** A local model on a laptop CPU takes about 40 seconds a call and answers differently run to run.
- **Task:** Make AI triage fast and repeatable enough to use every day.
- **Action:** Each agent answers in plain code when one clear signal decides (a retry that passed,
  a network error, a locator timeout) and asks the model only for the rest
  ([ADR 0014](../adr/0014-agents-rules-first-on-the-ai-sdk.md)).
- **Result:** Rules settle most of the labelled triage failures instantly and correctly, the model
  handles the rest, and CI never needs a model at all.

## Questions to expect

The `portfolio` topic in the quiz holds the questions an interviewer asks about this project, with
answers that point at the code: `pnpm aiqa quiz --topic portfolio`.
