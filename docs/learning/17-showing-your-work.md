# Showing your work: turning a test platform into evidence

A repository proves nothing to a reader who will not clone it. An interviewer or a hiring manager
gives a project a few minutes, so the work has to be checkable in those minutes: something to click,
numbers with their sources, and a story you can tell without notes. This stop is about the pieces
Phase 13 added for that, and how to talk about them ([plan](../portfolio-plan.md)).

## 1. Something to click, with no set-up

- **A live demo** ([`/demo/`](https://logeshlodi.github.io/AI-QA-Platform/demo/)): the web app's
  pages rendered from the fixed fixture set as plain files, with no sign-in and no script, rebuilt by
  the docs workflow on every push. `apps/web/scripts/live-demo.ts` fails the build if a page keeps a
  script or lacks the banner that says the data is recorded.
- **A demo GIF** in the README: failure, triage, heal, patch and dashboard, from real commands
  (`scripts/demo-frames.mjs`), so it cannot drift from what the platform does.
- **Sample outputs** ([`samples/`](../samples/README.md)): what each command writes, from the same
  fixture set, checked by `pnpm samples:check` so no private path, e-mail or secret gets in.

## 2. Numbers that name their source

A number without a source invites the question "measured how?", and an invented one ends the
conversation. The case study ([`case-study.md`](../case-study.md)) keeps three kinds apart: what is
counted from the repository, what the rules decide with no model, and what the laptop measured,
each row citing the `STATUS.md` section that writes the run up. What is not measured yet is listed
as such. `pnpm case-study` writes the figures, so they move when the repository does.

## 3. Documents a reader can keep

- **The architecture PDF**, printed from the docs site in CI (`pnpm docs:pdf`) and held against a
  baseline with `@aiqa/doc-compare`: page count, titles in order, tagged, no diagram left as source.
- **ADRs** for every decision, so "why" has an answer that predates the interview.

## 4. Telling it

The drafts in [`portfolio/`](../portfolio/README.md) are written to be edited into your own voice: a
blog series, a LinkedIn post, a resume section and stories in STAR form (situation, task, action,
result). Three habits make the stories land:

- **Lead with the problem, not the tool.** "A healed test can pass over a removed button" is more
  interesting than "I built a healer".
- **Give one number and its source.** "Killing Kafka's pod lost 7 of 300 orders; after the fix,
  none" is a story. "Improved reliability" is not.
- **Say what did not work.** Retrieval did not help Triage or the Generator, so it is off for them.
  Interviewers trust a candidate who measured and reported a miss.

## Run

```bash
pnpm samples && pnpm samples:check     # sample outputs, regenerated and checked
pnpm case-study                        # the case study's figures from this commit
pnpm aiqa quiz --topic portfolio       # the questions an interviewer asks about this project
```

## Questions to answer out loud

1. Which figure in the case study would you lead with, and what is its source?
2. What would you say if asked for a number that is still "to be measured"?
3. Pick one ADR and explain the decision, the alternative, and what it cost.
