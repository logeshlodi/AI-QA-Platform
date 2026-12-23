# Showing your work: turning a test platform into evidence

Chapter-template: v1

## About this chapter

- **Read time:** 30 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** any two guides on this path, and
  [Playwright 9: the interview](courses/playwright/09-interview.md)
- **Learning objectives:** by the end you can
  - show a project to someone who has five minutes;
  - give a number together with its source;
  - tell a story about a problem, with an honest ending.

A [repository](glossary.md#repository) proves nothing to a reader who will not clone it. An interviewer or a hiring manager gives a project a few minutes. The work has to be checkable in that time: something to click, numbers with their sources, and a story you can tell without notes. This stop is about the pieces
Phase 13 added for that, and how to talk about them ([plan](../portfolio-plan.md)).

## 1. Something to click, with no set-up

- **A live demo** ([`/demo/`](https://logeshlodi.github.io/AI-QA-Platform/demo/)): the web app's pages, rendered from the fixed [fixture](glossary.md#fixture) set as plain files. There is no sign-in and no script, and the docs workflow rebuilds them on every push. `apps/web/scripts/live-demo.ts` fails the build if a page keeps a
  script or lacks the banner that says the data is recorded.
- **A short demo animation** in the [README](glossary.md#readme): failure, triage, heal, patch and dashboard, from real commands
  (`scripts/demo-frames.mjs`), so it cannot drift from what the platform does.
- **Sample outputs** ([`samples/`](../samples/README.md)): what each command writes, from the same
  fixture set, checked by `pnpm samples:check` so no private path, e-mail or secret gets in.

## 2. Numbers that name their source

A number without a source invites the question "measured how?", and an invented one ends the
conversation. The case study ([`case-study.md`](../case-study.md)) keeps three kinds apart: what is counted from the repository, what the rules decide with no model, and what the laptop measured. Each measured row cites the `STATUS.md` section that writes the run up. What is not measured yet is listed
as such. `pnpm case-study` writes the figures, so they move when the repository does.

## 3. Documents a reader can keep

- **The architecture [PDF](glossary.md#pdf)**, printed from the docs site in [CI](glossary.md#ci) (`pnpm docs:pdf`) and held against a
  baseline with `@aiqa/doc-compare`: page count, titles in order, tagged, no diagram left as source.
- **[ADRs](glossary.md#adr)** for every decision, so "why" has an answer that predates the interview.

## 4. Telling it

The drafts in [`portfolio/`](../portfolio/README.md) are written to be edited into your own voice. They hold a blog series, a LinkedIn post, a resume section, and stories in the form of situation, task, action and result (STAR). Three habits make the stories land:

- **Lead with the problem, not the tool.** "A healed test can pass over a removed button" is more
  interesting than "I built a healer".
- **Give one number and its source.** "Killing Kafka's pod lost 7 of 300 orders; after the fix,
  none" is a story. "Improved reliability" is not.
- **Say what did not work.** Retrieval did not help Triage or the Generator, so it is off for them.
  Interviewers trust a candidate who measured and reported a miss.

## Questions to answer out loud

1. Which figure in the case study would you lead with, and what is its source?
2. What would you say if asked for a number that is still "to be measured"?
3. Pick one ADR and explain the decision, the alternative, and what it cost.

## Concept: claims with evidence

### What it is

A claim with evidence is a statement that the listener can check: a number, where it was measured,
and a link to the place that shows it.

### Why we need it

Many people write "improved reliability". A reader cannot tell it from an empty phrase. One number
with a source says more, and it survives the question "measured how?".

### Simple explanation

Use three parts: the problem, the number, the source.

"Killing Kafka's pod lost 7 of 300 orders. After the fix, none. The run is written up in the
status page."

If something is not measured, say so. If it did not work, say that too.

### Analogy

A house advert. "Lovely and bright" convinces nobody. "South-facing, 84 square metres, plan
attached" does. The comparison stops at purpose: an advert hides the damp cellar, and you should
mention yours.

### Diagram

```mermaid
flowchart LR
  P[Problem] --> N[Number] --> S[Source]
  S --> Q{Can they check it?}
  Q -->|yes| T[Trust]
  Q -->|no| R[Measure it, or leave it out]
```

### Real-world example

Two candidates both "know performance testing". One shows a chart, says which machine it came
from, and explains the odd point. The conversation is now about the work.

### Enterprise and production example

In companies, the same habit decides budgets. A proposal with a measured problem and a small trial
is easier to approve than one with a large [promise](glossary.md#promise).

### In this repository

- [`case-study.md`](../case-study.md) names a source for each figure, and lists what is not measured
  yet.
- [`figures.ts`](../../scripts/case-study/figures.ts) writes the figures from the repository, so
  they cannot be typed in by hand.
- `pnpm samples:check` keeps private paths and secrets out of the sample outputs.

### When to use it and when not to

- Use it in a résumé, an interview, a [pull request](glossary.md#pr) and a report.
- Use it for bad news as well as good.
- Do not use a number that you cannot explain; one follow-up question will show it.
- Do not use figures from an employer's private systems.

### Advantages and disadvantages

| Advantages                   | Disadvantages                        |
| ---------------------------- | ------------------------------------ |
| Survives follow-up questions | Takes time to measure                |
| Easy to remember and repeat  | A number without context can mislead |

### Common mistakes

1. A percentage without the count behind it.
2. Naming tools instead of the problem they solved.
3. Leaving out the misses. A perfect story sounds invented.

### Best practices

- Practise the story aloud, in two minutes.
- Keep a list of results, with dates and links, as you work.
- Say what you would do differently.

### Production recommendations

Let a script write the figures wherever possible, and check them in CI. Review public pages for
private data before each release.

### Told three ways

- **To a junior engineer:** say what was wrong, what you measured, and where to look.
- **To a senior engineer:** lead with the problem, quantify with provenance, and volunteer the
  limits.
- **In an interview:** "I start with the problem, then give one number and its source. For
  example, a chaos test lost seven of 300 orders, and none after the fix. I also mention what did
  not help, such as retrieval for our triage agent."

### Questions

- **Interview:** Why mention something that failed?
  <details><summary>Answer</summary>It shows that you measure, and it makes the other numbers believable.</details>
- **Coding:** Rewrite "made the tests much faster" with evidence.
  <details><summary>Answer</summary>Name the suite, the time before and after, and the run or [commit](glossary.md#commit) where both can be seen.</details>
- **Scenario:** You are asked for a number that you never measured. What do you say?
  <details><summary>Answer</summary>That it is not measured yet, how you would measure it, and what you expect.</details>

## Exercises

1. Find a claim in your own résumé that has no number, and repair it.
2. Choose one decision record and explain it in one minute.
3. Name one thing in this project that did not work.

## Hands-on lab

Make the sample outputs and the figures again from your own copy. A correct result: the check
passes, and the figures match the repository as it is now.

```bash
pnpm samples && pnpm samples:check     # sample outputs, regenerated and checked
pnpm case-study                        # the case study's figures from this commit
pnpm aiqa quiz --topic portfolio       # the questions an interviewer asks about this project
```

## Mini project

Record yourself for two minutes with one story from this project: problem, number, source, limit.
Listen once, cut what is not needed, and record it again.

## Quiz

`pnpm aiqa quiz --topic portfolio` asks more questions on this subject. Three to start with:

1. What three parts does a strong claim have? <details><summary>Answer</summary>The problem, the number and the source.</details>
2. What do you do with a figure that is not measured? <details><summary>Answer</summary>Say that it is not measured yet.</details>
3. Why does a script write the figures? <details><summary>Answer</summary>They then follow the repository and cannot be made up.</details>

## Flashcards

| Front         | Back                                              |
| ------------- | ------------------------------------------------- |
| Evidence      | Something the listener can check                  |
| STAR          | Situation, task, action, result                   |
| Sample output | What a command writes, shown without private data |
| Limit         | What your number does not show                    |

## Summary

Give people something to click, numbers with a source, and a short story about a problem. Say what
did not work.

## Revision

In a week, tell one story from this project from memory, with its number and its source.

## See also

- [Playwright 9: the interview](courses/playwright/09-interview.md).
- [Portfolio drafts](../portfolio/README.md) and the [case study](../case-study.md).
- [The 60-day plan](60-day-plan.md), to go through the path again with a schedule.
