# The bug life cycle

Chapter-template: v1

## About this chapter

- **Read time:** 20 minutes
- **Difficulty:** Beginner
- **Prerequisites:** [Writing a test case](04-writing-a-test-case.md)
- **Learning objectives:** by the end you can
  - write a [bug report](../glossary.md#bug-report) a developer can act on without asking you anything;
  - tell [severity](../glossary.md#severity) from [priority](../glossary.md#priority);
  - follow a [bug](../glossary.md#bug) through its states, from new to closed.

## Concept: the bug report

### What it is

A **bug report** (also called a defect or issue) describes one problem. It has a title and the steps
to make it happen again (to **reproduce** it). It says what you expected, what happened instead and
the environment, with evidence such as a screenshot or a [trace](../glossary.md#trace).

### Why we need it

A developer who cannot make a bug happen cannot fix it. A clear report saves hours of back and forth,
and is the record of what was wrong.

### Simple explanation

Title: "Cart badge shows 0 after adding the backpack as problem_user". Steps: sign in as
`problem_user`, click Add to cart on the backpack. Expected: badge shows 1. Actual: badge shows 0.
Environment: Chrome 131, Windows 11. Evidence: screenshot.

### Analogy

Telling a doctor what is wrong: where it hurts, since when, what makes it worse. "I feel ill" gets
you nowhere; "sharp pain here after eating, since Monday" does.

### Diagram

```mermaid
flowchart TB
  T[Title: what is wrong, where] --> S[Steps to reproduce]
  S --> E[Expected] --> A[Actual]
  A --> V[Environment and version]
  V --> X[Evidence: screenshot, log, trace]
  X --> SP[Severity and priority]
```

### Real-world example

A tester at a travel site reports "Return date picker allows a date before the departure date", with
the exact dates used, the browser, and a short screen recording.

### Enterprise and production example

Reports go into a tracker such as Jira, Azure Boards or [GitHub](../glossary.md#github) Issues. Each has a
**severity** (how bad the effect is: critical, major, minor) and a **priority** (how soon to fix:
now, this [sprint](../glossary.md#sprint), later). They
differ: a typo on the home page is minor severity but may be high priority before a launch.

### In this repository

[`.github/ISSUE_TEMPLATE/bug_report.yml`](../../../.github/ISSUE_TEMPLATE/bug_report.yml) is the form
for a bug here: what happened, steps to reproduce, the output, and the environment. When a browser
test failed, it asks for the [Playwright](../glossary.md#playwright) trace (`trace.zip`). A trace records every step of a
test so a developer can replay it.

### When to use it and when not to

- Report every bug that a user could meet, even if it seems small.
- Do not report "it is slow" or "it looks odd" without steps and numbers; investigate first.

### Advantages and disadvantages

| Advantages                                       | Disadvantages                       |
| ------------------------------------------------ | ----------------------------------- |
| A developer can fix it without asking you        | Takes a few minutes longer to write |
| A searchable record: duplicates are easy to find | Vague reports clog the tracker      |

### Common mistakes

1. Several problems in one report. Write one report per bug.
2. Opinion instead of facts ("the design is ugly"). Say what the requirement says and what you see.
3. Leaving out the environment; many bugs appear on one browser only.

### Best practices

- Reproduce the bug at least twice before reporting, and note if it happens only sometimes.
- Search for an existing report first.
- Keep the steps minimal: remove every step the bug does not need.

### Production recommendations

Attach evidence that does not expire (a trace, a log extract, a recording), never real customer data
or passwords; mask them. Link the report to the failing test and the requirement.

### Told three ways

- **To a junior engineer:** title, steps, expected, actual, environment, evidence; one bug per report.
- **To a senior engineer:** a good report shortens the time to fix; make it minimal, reproducible and
  evidenced, and set severity and priority separately.
- **In an interview:** "My bug reports have a specific title, minimal steps, expected and actual
  results, the environment, and evidence. Here the issue template asks for exactly that, plus the
  Playwright trace when a browser test failed."

### Questions

- **Interview:** Severity versus priority?
  <details><summary>Answer</summary>Severity is how bad the effect is; priority is how soon it
  must be fixed. They are set separately.</details>
- **Coding:** Open `bug_report.yml`. Which fields are required?
  <details><summary>Answer</summary>What happened, steps to reproduce, and the environment.</details>
- **Scenario:** A bug happens one time in five. How do you report it?
  <details><summary>Answer</summary>Say so, with how many tries, and attach evidence from a
  failing try.</details>

## Concept: the bug's states

### What it is

A bug moves through **states** from when it is found to when it is finished: New, Assigned, Open (in
progress), Fixed, Retest, Verified and Closed. It can also be Rejected, a Duplicate, Deferred (fix
later) or Reopened.

### Why we need it

States tell everyone who must act next. A bug "Fixed" but not retested is not finished; a bug
"Reopened" shows the fix did not work.

### Simple explanation

You report it (New). A lead gives it to a developer (Assigned). The developer works on it (Open) and
fixes it (Fixed). You check it again (Retest); it works (Verified, then Closed). If it still fails,
it goes back (Reopened).

### Analogy

A parcel's tracking page: ordered, packed, shipped, out for delivery, delivered. "Returned to sender"
is the Rejected state.

### Diagram

```mermaid
stateDiagram-v2
  [*] --> New
  New --> Assigned
  New --> Rejected
  New --> Duplicate
  Assigned --> Open
  Open --> Fixed
  Open --> Deferred
  Fixed --> Retest
  Retest --> Verified
  Retest --> Reopened
  Reopened --> Open
  Verified --> Closed
  Closed --> [*]
```

### Real-world example

A tester reports a wrong tax total (New). It is assigned and fixed. In retest, the total is right for
one country but wrong for another, so it is Reopened with the new case added.

### Enterprise and production example

Trackers enforce the workflow: only a tester may move Retest to Verified, and a bug cannot close
without a linked fix. Dashboards count bugs per state, and how long each spends in each state.

### In this repository

GitHub Issues has fewer states (open and closed), with labels such as `bug` for the rest. A fix
arrives as a [pull request](../glossary.md#pr) that says which issue it closes; the [CI](../glossary.md#ci) checks on that pull request are the
retest, and merging closes the issue. A test that cannot be trusted right now (it fails only
sometimes) is put in [quarantine](../glossary.md#quarantine) ([`packages/shared/src/quarantine.ts`](../../../packages/shared/src/quarantine.ts)):
taken out of the gate but not deleted, until someone fixes it. That is the [repository](../glossary.md#repository)'s version of
Deferred, for tests.

### When to use it and when not to

- Use the full workflow when several people share bugs.
- A solo project can use open and closed, as long as every fix is retested.

### Advantages and disadvantages

| Advantages                               | Disadvantages                           |
| ---------------------------------------- | --------------------------------------- |
| Everyone sees who acts next              | Too many states slow a small team       |
| Shows bottlenecks (bugs stuck in Retest) | States lie if people do not update them |

### Common mistakes

1. Closing a bug without retesting it.
2. Reopening an old bug for a new, different problem; report the new one and link them.

### Best practices

- Retest the exact steps of the report, plus one nearby case.
- When a bug is fixed, add an [automated test](../glossary.md#automation) that would have caught it.

### Production recommendations

Measure the time from New to Closed for critical bugs, and add a regression test for every fixed
bug so the same bug cannot quietly come back.

### Told three ways

- **To a junior engineer:** New, Assigned, Open, Fixed, Retest, Verified, Closed; Reopened if the fix fails.
- **To a senior engineer:** the workflow makes ownership explicit; the useful numbers are time in
  state and reopen rate.
- **In an interview:** "A bug goes from New through Assigned and Fixed to Retest; I verify it and
  close it, or reopen it with what still fails. Every fix should come with a test that would have
  caught it."

### Questions

- **Interview:** What is a Deferred bug?
  <details><summary>Answer</summary>A real bug the team agrees to fix later, with a reason.</details>
- **Coding:** Read `quarantine.ts`. What does quarantining a test do?
  <details><summary>Answer</summary>Normal runs leave the test out, so it cannot turn a
  build red; a separate job still runs it and records the result, without blocking.</details>
- **Scenario:** A developer marks a bug Rejected, saying "works for me". What do you do?
  <details><summary>Answer</summary>Compare environments and data, add the missing detail, and
  show it again with evidence.</details>

## Exercises

1. Write a bug report for a bug you found in chapter 2's lab with `problem_user`.
2. Draw the states your report would pass through.

## Hands-on lab

Run `pnpm test:smoke`, open the [HTML report](../glossary.md#html) (`pnpm report:html`) and a trace of one test
(`npx playwright show-trace <trace.zip>`). Find the step you would attach to a bug report.

## Mini project

Find three bugs on SauceDemo as `problem_user`, write a full report for each, and give each a
severity and a priority with one sentence of reasoning.

## Quiz

1. Which state follows Fixed? <details><summary>Answer</summary>Retest.</details>
2. One bug or several per report? <details><summary>Answer</summary>One.</details>
3. What evidence does this repository ask for? <details><summary>Answer</summary>The output and the Playwright trace.</details>

## Flashcards

| Front     | Back                                  |
| --------- | ------------------------------------- |
| Severity  | How bad the effect is                 |
| Priority  | How soon to fix                       |
| Reopened  | The fix did not work                  |
| Reproduce | Make the bug happen again, with steps |

## Summary

A bug report is minimal steps, expected, actual, environment and evidence, one bug at a time.
The bug then moves through states until a tester verifies the fix; add a test so it stays fixed.

## Revision

In a week, draw the state diagram from memory, and name one reason for each of Rejected and Deferred.

## See also

- [Computer and terminal basics](06-computer-and-terminal.md), next.
- [Troubleshooting](../../troubleshooting.md).
