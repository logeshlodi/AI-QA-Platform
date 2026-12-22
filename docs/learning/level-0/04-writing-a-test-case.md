# Writing a test case

Chapter-template: v1

## About this chapter

- **Read time:** 25 minutes
- **Difficulty:** Beginner
- **Prerequisites:** [Manual testing basics](02-manual-testing-basics.md), [SDLC and STLC](03-sdlc-and-stlc.md)
- **Learning objectives:** by the end you can
  - write a [test case](../glossary.md#test-case) with every part another person needs to run it;
  - link a test case to the requirement it checks ([traceability](../glossary.md#traceability));
  - compare a written case with the [automated test](../glossary.md#automation) made from it in this [repository](../glossary.md#repository).

## Concept: the test case

### What it is

A **test case** is a written check: an id, a title, the starting conditions (**[preconditions](../glossary.md#precondition)**),
numbered steps, and the expected result of each step. Anyone can run it and reach the same verdict.

### Why we need it

Memory is unreliable and people change teams. A written case lets a new tester run the check, lets
a reviewer see what is covered, and is the starting point for automating it.

### Simple explanation

Title: "A locked-out user is refused". Precondition: on the login page. Steps: enter
`locked_out_user` and its password; click Login. Expected: an error says the user is locked out.

### Analogy

Directions to a friend's house: where you start, each turn, and what you should see ("the blue gate
on your left"). If the directions only say "go to the house", they are useless to someone new.

### Diagram

```mermaid
flowchart TB
  ID[ID and title] --> PRE[Preconditions]
  PRE --> S1[Step 1: action] --> E1[Expected 1]
  E1 --> S2[Step 2: action] --> E2[Expected 2]
  E2 --> R[Pass or fail, with evidence]
```

### Real-world example

A bank's case "Transfer more than the daily limit" starts from "an account with 10,000 in it and a
5,000 daily limit". Its steps send 5,001. It expects a message, and a balance that has not changed.

### Enterprise and production example

Teams keep cases in a **test management tool** (TestRail, Xray, Zephyr), grouped into suites, each
with a [priority](../glossary.md#priority) and a link to its requirement. A **test run** records who ran what, on which build,
with which result.

### In this repository

[`docs/examples/testcases/add-to-cart.md`](../../examples/testcases/add-to-cart.md) is a case
written in plain text (id `SD-101`). [`testrail-login.csv`](../../examples/testcases/testrail-login.csv)
holds two cases in TestRail's export format. The `testcase-to-automation` skill turns such a case into
a [Playwright](../glossary.md#playwright) test; [`saucedemo.smoke.spec.ts`](../../../packages/playwright-framework/tests/smoke/saucedemo.smoke.spec.ts)
contains the automated form of the locked-out case.

### When to use it and when not to

- Write cases for anything that must be checked the same way more than once.
- Do not write a case for a one-off [exploratory](../glossary.md#exploratory-testing) idea; write a [charter](../glossary.md#charter) and notes instead.

### Advantages and disadvantages

| Advantages                                        | Disadvantages                              |
| ------------------------------------------------- | ------------------------------------------ |
| Repeatable by anyone; easy to review and automate | Goes out of date when the software changes |
| Shows coverage: what is checked, what is not      | Writing many detailed cases takes time     |

### Common mistakes

1. Steps without expected results. Every step that changes something should say what you see next.
2. Two checks in one case ("login works and the cart works"). When it fails, you do not know which.
3. Hidden preconditions ("as the admin" without saying which account).

### Best practices

- Title it with what the user gets: "a locked-out user is told why", not "Login test 2".
- One behaviour per case; independent of other cases' order.
- Use concrete data (`locked_out_user`), never "a bad user".

### Production recommendations

Review cases like code, retire ones for removed features, and keep the priority current so a short
run picks the right ones. Never put a real customer's personal data in a case.

### Told three ways

- **To a junior engineer:** id, title, preconditions, steps, expected results: enough for a stranger.
- **To a senior engineer:** a case is a unit of coverage and the spec for automation; keep it
  independent, prioritised and traceable.
- **In an interview:** "A good test case has an id, a user-facing title, preconditions, numbered
  steps with expected results, and concrete data. In this repository `SD-101` is written like that,
  and its automated version uses the same title and checks."

### Questions

- **Interview:** What makes a test case "independent"?
  <details><summary>Answer</summary>It sets up its own start and does not need another case to
  run first.</details>
- **Coding:** Compare `C102` in `testrail-login.csv` with the second test in `saucedemo.smoke.spec.ts`.
  Which line is the expected result?
  <details><summary>Answer</summary>`expect(loginPage.error).toContainText('Sorry, this user has been locked out.')`.</details>
- **Scenario:** A case fails, but the tester cannot say at which step. What was missing?
  <details><summary>Answer</summary>An expected result for each step.</details>

## Concept: traceability

### What it is

**Traceability** is linking each requirement to the test cases that check it, and each test to its
requirement. A table of these links is a **traceability matrix**.

### Why we need it

It answers two questions fast: "is every requirement tested?" and "if this requirement changes,
which tests change?". Auditors in banking and health often ask for it.

### Simple explanation

Requirement `SHOP-1` is "a user can sign in". Tests that check it carry the tag `SHOP-1`. A report
lists `SHOP-1` with its tests and their last result; a requirement with no tests stands out.

### Analogy

A library catalogue: every book has a shelf number, and every shelf lists its books. You can go from
either side to the other.

### Diagram

```mermaid
flowchart LR
  R1[SHOP-1: sign in] --> T1[logs in and sees six products]
  R1 --> T2[a locked-out user is told why]
  R2[SHOP-2: see products] --> T1
  R3[SHOP-9: wish list] -.-> X[no test yet]
```

### Real-world example

A medical device maker must show, for each safety requirement, the test that checked it and the
result on the release build, before a regulator allows the device on sale.

### Enterprise and production example

Requirements live in Jira, cases in Xray or TestRail, and results come from [CI](../glossary.md#ci). Each automated test
carries its requirement's key, so the matrix is built from the test results, not maintained by hand.

### In this repository

The [smoke](../glossary.md#smoke-test) spec annotates its tests with `requirement('SHOP-1', 'SHOP-2')`. The tag and annotation
rules are in [`docs/tags-and-traceability.md`](../../tags-and-traceability.md), and the
`requirements-checker` skill reports each acceptance criterion as tested or missing.

### When to use it and when not to

- Use it when requirements are written down and someone must show coverage.
- Do not build a large matrix by hand for a two-person prototype; a tag on each test is enough.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                  |
| --------------------------------------------- | ---------------------------------------------- |
| Gaps in coverage are visible at once          | Links go stale unless they come from the tests |
| Impact of a requirement change is easy to see | Counts tests, not how good they are            |

### Common mistakes

1. Linking a test to a requirement it does not really check, to make the matrix look full.

### Best practices

- Put the requirement key on the test itself, so the link travels with it.
- Read the matrix for the empty rows, not the full ones.

### Production recommendations

Generate the matrix from CI results on every release and keep it with the release, so it shows what
was checked on that build.

### Told three ways

- **To a junior engineer:** every requirement points to its tests, and every test to its requirement.
- **To a senior engineer:** generate traceability from annotations in the test results; use it for
  gaps and change impact, not as a quality score.
- **In an interview:** "I tag each test with its requirement key, as the smoke spec here does with
  SHOP-1. I build the matrix from CI results, so a requirement with no passing test is visible."

### Questions

- **Interview:** What is a traceability matrix for?
  <details><summary>Answer</summary>Showing which tests cover each requirement, and finding the
  requirements with none.</details>
- **Coding:** Find `requirement(` in the smoke spec. Which requirements does it name?
  <details><summary>Answer</summary>`SHOP-1` and `SHOP-2`.</details>
- **Scenario:** A requirement changes. How do you find the tests to update?
  <details><summary>Answer</summary>Look up its key in the matrix, or search the tests for it.</details>

## Exercises

1. Rewrite "test the login" as a full test case.
2. Give each of your five login checks from chapter 1 an id, preconditions and expected results.

## Hands-on lab

Run the locked-out case by hand on <https://www.saucedemo.com>, then run
`pnpm --filter @aiqa/playwright-framework exec playwright test tests/smoke -g "locked-out"` and compare what the program checked with what you checked.

## Mini project

Write five test cases for SauceDemo checkout and a small traceability table that links them to
requirements you write yourself (`CHK-1`, `CHK-2` …).

## Quiz

1. Name the parts of a test case. <details><summary>Answer</summary>Id, title, preconditions, steps, expected results.</details>
2. Why one behaviour per case? <details><summary>Answer</summary>A failure then tells you exactly what broke.</details>
3. What does an empty matrix row mean? <details><summary>Answer</summary>A requirement with no test.</details>

## Flashcards

| Front           | Back                                                  |
| --------------- | ----------------------------------------------------- |
| Precondition    | What must be true before step 1                       |
| Expected result | What you should see after a step                      |
| Traceability    | Requirement ↔ test links                              |
| Test run        | Who ran which cases, on which build, with what result |

## Summary

A test case is directions a stranger can follow: id, title, preconditions, steps and expected
results, with concrete data. Link each to its requirement, ideally with a tag on the test itself.

## Revision

In a week, write a case for a feature you know in five minutes, and check it against the parts list.

## See also

- [The bug life cycle](05-bug-life-cycle.md), next.
- [Tags and traceability](../../tags-and-traceability.md).
