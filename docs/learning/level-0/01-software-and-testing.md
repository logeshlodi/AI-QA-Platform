# What software and testing are

Chapter-template: v1

## About this chapter

- **Read time:** 20 minutes
- **Difficulty:** Beginner
- **Prerequisites:** none. You need only to have used an app or a website.
- **Learning objectives:** by the end you can
  - explain what software is, and what a [bug](../glossary.md#bug) is, in your own words;
  - say why teams test, and what testing can and cannot prove;
  - point at a real test in this [repository](../glossary.md#repository) and say what it checks.

## Concept: software

### What it is

Software is a set of instructions that tells a computer what to do. An app on your phone, a website
and the program that runs a cash machine are all software.

### Why we need it

A computer does nothing on its own. Software turns it into a shop, a bank or a game. Because people
rely on it for money, health and work, it must do what it says it does.

### Simple explanation

Software takes **input** (what you type or tap), does some **processing** (follows its
instructions) and gives **output** (what you see). A shopping site takes "add this backpack",
updates your cart, and shows "1" on the cart icon.

### Analogy

A recipe is like software. The ingredients are the input, the steps are the processing and the cake
is the output. If a step says "bake for 300 minutes" instead of 30, you get a burnt cake: a bug. The
comparison stops working when software runs millions of times a day, for many people at once.

### Diagram

```mermaid
flowchart LR
  I[Input: you tap Add to cart] --> P[Processing: the shop adds the item] --> O[Output: the cart shows 1]
```

### Real-world example

A food delivery app takes your address and order, sends it to a restaurant, and shows you a map of
the rider. Each part is software, written by different people.

### Enterprise and production example

A bank runs hundreds of programs (**services**: small programs that each do one job) that talk to
each other. A payment passes through a website, a fraud check, an account service and a message to
another bank. "[Production](../glossary.md#production)" means the real system that customers use, as opposed to a test copy.

### In this repository

[`apps/order-service`](../../../apps/order-service) is a small piece of software: it takes orders and
stores products. [`apps/web`](../../../apps/web) is a website that uses it. The tests in this repository
check both.

### When to use it and when not to

- Use software when a task repeats, needs to be fast, or must be the same every time.
- Do not assume software is right because a computer did it: it does exactly what it was told,
  including the mistakes.

### Advantages and disadvantages

| Advantages                         | Disadvantages                                         |
| ---------------------------------- | ----------------------------------------------------- |
| Fast, tireless, the same each time | A mistake repeats every time, for every user          |
| Easy to copy to millions of users  | Hard to see inside: you see the output, not the steps |

### Common mistakes

1. Thinking a bug is always a crash. Most bugs are quieter: a wrong price, a missing message, a slow
   page. Look at what the software should do, not only whether it runs.

### Best practices

- Describe software by what it does for a person ("lets a customer pay"), not by how it is built.
  That is what you will test.

### Production recommendations

Before software reaches real users, a team agrees what "working" means, checks it in a test copy,
and watches the real system after release. The rest of this course teaches each step.

### Told three ways

- **To a junior engineer:** software is instructions; a bug is when the output is not what a person
  should get.
- **To a senior engineer:** software is a system of services with inputs, state and outputs; most
  risk sits where they meet.
- **In an interview:** "Software is a set of instructions that turns input into output for a user.
  A defect is any difference between what it does and what it should do. In this repository the
  order service is an example: it takes an order and must return the right total."

### Questions

- **Interview:** What is a bug?
  <details><summary>Answer</summary>A difference between what the software does and what it should
  do, as the requirement or a reasonable user expects.</details>
- **Coding:** none yet. Open [`apps/order-service/src/main.ts`](../../../apps/order-service/src/main.ts)
  and find one line that turns input into output.
- **Scenario:** The cart shows "1" but the checkout page shows two items. Is this a bug?
  <details><summary>Answer</summary>Yes: two outputs of the same software disagree.</details>

## Concept: testing

### What it is

Testing is checking software to find out whether it does what it should, and finding the places
where it does not.

### Why we need it

Every person who writes software makes mistakes. Testing finds them before a customer does. A bug
found by a tester costs minutes; the same bug found by a customer can cost money and trust.

### Simple explanation

A test has three parts: **set up** (get to the starting point), **act** (do one thing) and
**check** (compare what happened with what should happen). If they match, the test passes.

### Analogy

Tasting soup before you serve it. You cannot prove the soup is perfect, but you can catch too much
salt. The comparison stops working at scale: a chef tastes once, while software must be checked
again after every change.

### Diagram

```mermaid
flowchart LR
  S[Set up: open the login page] --> A[Act: sign in as a user] --> C{Check: do I see Products?}
  C -- yes --> P[Pass]
  C -- no --> F[Fail: report a bug]
```

### Real-world example

Before an airline puts a new booking page live, testers book flights with valid and invalid dates,
cards that work and cards that are declined, and check each result.

### Enterprise and production example

A large team runs thousands of [automated tests](../glossary.md#automation) on every change (**automated** means a program
runs the checks instead of a person). Testers still explore by hand, because a program only checks
what someone thought of in advance.

### In this repository

[`packages/playwright-framework/tests/smoke/saucedemo.smoke.spec.ts`](../../../packages/playwright-framework/tests/smoke/saucedemo.smoke.spec.ts)
is a test file. One test signs in as a standard user and checks the page title says `Products` and
six products are shown. Another signs in as a locked-out user and checks the error message.

### When to use it and when not to

- Test whatever would hurt a user or the business if it broke.
- Do not test everything equally: you will run out of time. Spend more effort where the risk is
  higher (payments before the colour of a footer).

### Advantages and disadvantages

| Advantages                               | Disadvantages                                     |
| ---------------------------------------- | ------------------------------------------------- |
| Finds bugs early, when they are cheap    | Can show bugs are there, never that none are left |
| Gives a team confidence to change things | Takes time, and tests themselves need maintaining |

### Common mistakes

1. Testing only the "happy path" (everything goes right). Also test wrong input, empty input and a
   user who gives up halfway.
2. A test that never fails. If you cannot make a test fail by breaking the software, it checks
   nothing.

### Best practices

- Write down what you expected **before** you look at the result, so you are not persuaded by it.
- Each test checks one thing a user would notice.

### Production recommendations

Run the most important tests (a **[smoke](../glossary.md#smoke-test)** test: "is it usable at all?") on every change, and the
full set before each release. In this repository `pnpm test:smoke` is that quick first check.

### Told three ways

- **To a junior engineer:** set up, act, check; a test that cannot fail is not a test.
- **To a senior engineer:** testing reduces the risk of a release; choose depth by risk, and make
  every failure tell you what broke.
- **In an interview:** "Testing gives information about quality: it finds where the software
  differs from what it should do. It cannot prove there are no bugs, so I test by risk. For
  example, the smoke suite here checks login for a normal and a locked-out user first."

### Questions

- **Interview:** Can testing prove software has no bugs?
  <details><summary>Answer</summary>No. It can show bugs are present. Passing tests only say the
  cases you tried worked.</details>
- **Coding:** Read the smoke spec above. Which line is the "check"?
  <details><summary>Answer</summary>The `expect(...)` lines.</details>
- **Scenario:** You have one hour before a release. What do you test?
  <details><summary>Answer</summary>The paths with the highest risk: sign-in, paying, and what this
  release changed.</details>

## Exercises

1. Pick an app you use daily. Write its input, processing and output for one action.
2. Write three things that could go wrong with that action.

## Hands-on lab

Run `pnpm test:smoke` (the [README](../glossary.md#readme)'s Quick start shows how to install first). Then open
`saucedemo.smoke.spec.ts` and change `'Products'` to `'Product'`. Run it again: it fails. Read the
message, then put the word back. You have just seen a test catch a "bug".

## Mini project

Write, on paper, five checks for the SauceDemo login page (<https://www.saucedemo.com>): what you
do and what you expect to see. Keep it: chapter 4 turns it into proper [test cases](../glossary.md#test-case).

## Quiz

1. What are the three parts of a test? <details><summary>Answer</summary>Set up, act, check.</details>
2. What is a smoke test? <details><summary>Answer</summary>A quick check that the software is usable at all.</details>
3. Why test by risk? <details><summary>Answer</summary>Time is limited; spend it where a failure hurts most.</details>

## Flashcards

| Front      | Back                                                  |
| ---------- | ----------------------------------------------------- |
| Software   | Instructions that turn input into output              |
| Bug        | A difference between what software does and should do |
| Test       | Set up, act, check                                    |
| Smoke test | Is it usable at all?                                  |

## Summary

Software turns input into output. A bug is when that output is wrong for the user. Testing finds
bugs by setting up, acting and checking. It cannot prove there are none, so test by risk.

## Revision

In a week, explain to someone what testing can and cannot prove, without notes.

## See also

- [Manual testing basics](02-manual-testing-basics.md), next.
- [Testing types](../../testing-types.md) and [the testing pyramid](../../testing-pyramid.md).
