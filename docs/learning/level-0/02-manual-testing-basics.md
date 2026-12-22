# Manual testing basics

Chapter-template: v1

## About this chapter

- **Read time:** 25 minutes
- **Difficulty:** Beginner
- **Prerequisites:** [What software and testing are](01-software-and-testing.md)
- **Learning objectives:** by the end you can
  - explain scripted and [exploratory testing](../glossary.md#exploratory-testing), and when to use each;
  - choose test values with [equivalence partitions](../glossary.md#equivalence-partitioning) and [boundary values](../glossary.md#boundary-value-analysis);
  - find the boundaries in a real rule from this [repository](../glossary.md#repository).

## Concept: scripted and exploratory testing

### What it is

**Manual testing** is a person using the software to check it. **Scripted** testing follows steps
written in advance. **Exploratory** testing is learning, designing and running tests at the same
time, steered by what you notice.

### Why we need it

Scripts make sure the important checks are done the same way every time. Exploration finds the [bugs](../glossary.md#bug)
nobody thought to write down. You need both.

### Simple explanation

Scripted: "open the cart, click Checkout, expect a form". Exploratory: "I have 30 minutes to find
problems in checkout; what happens if I go back, refresh, or empty the cart in another tab?"

### Analogy

A scripted test is a guided tour that visits the same sights every time. Exploratory testing is
wandering the side streets with a map and a notebook. The tour misses side streets; the wanderer may
miss a main sight, which is why you plan a little even when you explore.

### Diagram

```mermaid
flowchart TB
  subgraph Scripted
    A[Written steps] --> B[Run the same way] --> C[Pass or fail]
  end
  subgraph Exploratory
    D[A goal and a time box] --> E[Try, notice, try again] --> F[Notes and bugs]
  end
```

### Real-world example

Before a sale, a shop's testers run a script that buys one item with each card type. Then each tester
spends an hour exploring the new discount banner: odd basket sizes, codes typed in lower case, two
codes at once.

### Enterprise and production example

Large teams write exploratory **[charters](../glossary.md#charter)**: one line saying what to explore, with what, to find what
("explore checkout with an expired card to find unclear errors"). Each session is time-boxed and its
notes are kept with the release.

### In this repository

Scripted cases live in `docs/examples/testcases`, for example
[`add-to-cart.md`](../../examples/testcases/add-to-cart.md). [`packages/playwright-framework/tests/exploratory/monkey.spec.ts`](../../../packages/playwright-framework/tests/exploratory/monkey.spec.ts)
is a program that explores by clicking at random, a "monkey test", which shows how far a machine
can explore without a person's judgement.

### When to use it and when not to

- Script what must be checked identically on every release (sign-in, payment).
- Explore new features, unclear requirements, and anything that changed a lot.
- Do not run a long manual script by hand on every change: that is what [automation](../glossary.md#automation) is for.

### Advantages and disadvantages

| Advantages                                           | Disadvantages                                        |
| ---------------------------------------------------- | ---------------------------------------------------- |
| Scripted: repeatable, easy to hand over and automate | Scripted: finds only what was predicted              |
| Exploratory: finds surprising bugs fast              | Exploratory: depends on the tester; harder to repeat |

### Common mistakes

1. Exploring without notes. If you cannot say what you tried, nobody can trust what you did not find.
2. Scripts with vague steps ("check it works"). A step needs an action and an expected result.

### Best practices

- Time-box exploration (30 to 90 minutes) and write a charter first.
- When exploring finds a bug, add a scripted or automated case so it cannot come back unnoticed.

### Production recommendations

Keep scripted cases where the team can find them, tagged by feature and risk, and keep exploratory
session notes with the release. Turn stable scripts into automated tests (later chapters).

### Told three ways

- **To a junior engineer:** a script is a recipe; exploring is tasting as you go. Write notes either way.
- **To a senior engineer:** scripted checks hold the regression line; chartered exploration covers
  the unknowns, and its findings feed the scripts.
- **In an interview:** "I use scripted tests for critical, stable paths and time-boxed exploratory
  sessions with a charter for new or risky areas. Each bug from exploration becomes a scripted or
  automated case, like the add-to-cart case in this repository."

### Questions

- **Interview:** What is an exploratory testing charter?
  <details><summary>Answer</summary>One line naming the area, the resources and the goal of a
  time-boxed session.</details>
- **Coding:** Open `monkey.spec.ts`. What does it check, if it clicks at random?
  <details><summary>Answer</summary>That nothing crashes or shows an error while it clicks; it
  cannot know if a result is right.</details>
- **Scenario:** A feature arrives with no written requirements. Script or explore first?
  <details><summary>Answer</summary>Explore, take notes and ask questions; script once the
  behaviour is agreed.</details>

## Concept: equivalence partitions and boundary values

### What it is

Two ways to choose a few test values that stand for many. **Equivalence partitioning** splits the
possible inputs into groups the software should treat the same way, and tests one value from each.
**Boundary value analysis** tests the edges between groups, where bugs cluster.

### Why we need it

You can never try every input. These techniques pick the values most likely to find a bug, with the
fewest tests.

### Simple explanation

If a quantity must be from 1 to 99, there are three groups: too small (0 and below), valid (1 to 99)
and too big (100 and above). Test one from each group, then the edges: 0, 1, 99 and 100.

### Analogy

A lift that holds 1 to 8 people. You do not test with 3, 4 and 5 people: they behave the same. You
test 0, 1, 8 and 9, because "up to 8" is where someone may have written `<` instead of `<=`.

### Diagram

```mermaid
flowchart LR
  A["0 or less: refused"] --- B["1 … 99: accepted"] --- C["100 or more: refused"]
  T1((0)) -.-> A
  T2((1)) -.-> B
  T3((99)) -.-> B
  T4((100)) -.-> C
```

### Real-world example

A form that takes ages 18 to 65: test 17, 18, 65 and 66, plus one middle value such as 40, an empty
field and text such as "abc".

### Enterprise and production example

A payments team lists every field's partitions (amount, currency, card expiry) in a table, and the
boundary values become automated tests that run on every change. A bug at "the last day of the
month" or "exactly the daily limit" is a boundary bug.

### In this repository

The order service's contract says an order line's quantity is a whole number from 1 to 99:
`quantity: z.number().int().min(1).max(99)` in
[`apps/order-service/src/contract.ts`](../../../apps/order-service/src/contract.ts). The values to
test are 0, 1, 99, 100, and also 1.5 (not a whole number) and `"2"` (text, not a number).

### When to use it and when not to

- Use them for any input with a range or a set of allowed values.
- They do not find bugs that depend on order or timing ("click twice fast"); explore for those.

### Advantages and disadvantages

| Advantages                             | Disadvantages                                       |
| -------------------------------------- | --------------------------------------------------- |
| Few tests, high chance of finding bugs | Assume you know the groups; a hidden rule is missed |
| Easy to explain and to review          | Combinations of fields need more techniques         |

### Common mistakes

1. Testing only the valid edges (1 and 99) and forgetting the invalid ones (0 and 100).
2. Forgetting values of the wrong kind: empty, text, negative, decimals.

### Best practices

- Write the partitions as a small table before testing; a reviewer can spot a missing group.
- Ask "what is the largest and smallest allowed?" for every field in a requirement.

### Production recommendations

Keep boundary cases as automated tests, because boundaries are where a later change (99 becomes 100)
quietly breaks things. Test the rule where it is enforced, usually the [API](../glossary.md#api), not only the screen.

### Told three ways

- **To a junior engineer:** split inputs into groups, test one per group, then test the edges.
- **To a senior engineer:** partitions minimise cases per field; boundaries target off-by-one
  errors; pair them with a combination technique for multi-field rules.
- **In an interview:** "For a range such as quantity 1 to 99, I test one value per partition and
  the boundaries 0, 1, 99 and 100, plus wrong types. In this repository that rule is a [zod](../glossary.md#zod) schema
  in the order service's contract, so I would test it at the API."

### Questions

- **Interview:** What are the boundary values for "a password of 8 to 64 characters"?
  <details><summary>Answer</summary>7, 8, 64 and 65 characters.</details>
- **Coding:** Write the partitions for `unitPriceCents: amount(1)` in `contract.ts` (read `amount`).
  <details><summary>Answer</summary>Below 1 refused; 1 up to `MAX_DB_INTEGER` (the
  largest whole number the database column holds) accepted; above it refused. Test 0, 1,
  `MAX_DB_INTEGER` and one more than it.</details>
- **Scenario:** A [bug report](../glossary.md#bug-report) says orders of 99 items fail. Where do you look first?
  <details><summary>Answer</summary>The rule's edge: whether the check uses "less than 99" instead
  of "up to 99".</details>

## Exercises

1. Write the partitions and boundary values for "a discount code of exactly 8 letters".
2. Write an exploratory charter for the SauceDemo cart.

## Hands-on lab

Run your charter on <https://www.saucedemo.com> for 20 minutes as `standard_user`, then as
`problem_user`. Write down every difference you find. (The second user exists to show bugs.)

## Mini project

The SauceDemo checkout form asks for a first name, a last name and a postal code. Write a table of
partitions and boundary values for each field. Then try them all by hand and record the results.

## Quiz

1. Name the boundary values for 1 to 99. <details><summary>Answer</summary>0, 1, 99, 100.</details>
2. What is a charter? <details><summary>Answer</summary>The goal of a time-boxed exploratory session.</details>
3. Why both scripted and exploratory? <details><summary>Answer</summary>Scripts repeat known checks; exploration finds the unexpected.</details>

## Flashcards

| Front                 | Back                                       |
| --------------------- | ------------------------------------------ |
| Equivalence partition | A group of inputs treated the same way     |
| Boundary value        | A value at the edge between two partitions |
| Exploratory testing   | Learn, design and run tests at once        |
| Charter               | Area, resources, goal, time box            |

## Summary

Script what must repeat; explore what is new. Pick test values with partitions and boundaries:
one per group, plus both sides of every edge, plus wrong types.

## Revision

In a week, write the boundary values for a rule you invent, in under a minute.

## See also

- [SDLC and STLC](03-sdlc-and-stlc.md), next.
- [Test strategy](../../test-strategy.md); [test data design](../06-data-and-messaging.md).
