# Contracts

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [API testing](04-api-testing.md) and
  [Testing types 1](courses/testing-types/01-functional-levels.md)
- **Learning objectives:** by the end you can
  - explain the difference between a provider's [promise](glossary.md#promise) and a consumer's need;
  - say which of the two checks catches a given change;
  - write a contract that does not break when an id changes.

This guide shows two kinds of [API](glossary.md#api) contract: what a provider promises, and what each consumer
relies on. It explains how to test both, and why you want both. [ADR](glossary.md#adr)
[0011](../adr/0011-contracts-openapi-and-pact.md) has the reasons.

## The provider's promise: OpenAPI

The order service builds its OpenAPI 3.1 document from the same [zod](glossary.md#zod) schemas it uses to check requests
(`apps/order-service/src/api.ts`) and serves it at `GET /openapi.json`. The document cannot drift from
the code, because it is generated from the code.

- `apps/order-service/tests/api.test.ts`: the document is valid OpenAPI 3.1, and its schemas still tell
  a good body from a bad one. A schema that accepts everything would make every check pass.
- `packages/data-framework/tests/http/openapi.spec.ts`: every response the running service can be made
  to give is checked against the document it publishes (`src/openapi.ts`, with Ajv). The last test
  proves the checker can fail.

## The consumers' needs: Pact

`packages/contract-tests` has two consumers that each write down only what they rely on:

| Consumer        | Talks to the service by  | Contract checked against                                                             |
| --------------- | ------------------------ | ------------------------------------------------------------------------------------ |
| `storefront`    | [HTTP](glossary.md#http) | The running service, after a state handler sets up each interaction's starting point |
| `notifications` | Kafka events             | The service's own event builders in `events.ts`, the functions it publishes with     |

1. Consumer tests run the real client code against Pact's mock server and write a pact file.
2. The provider check replays the pact against the real service. "An order is confirmed" is a provider
   state: the handler puts a product in stock, places the order and waits until it is confirmed.
3. Matchers (`uuid()`, `integer()`, `equal('confirmed')`) say what matters about a value, so the
   contract does not break when an id changes.

## Why both

The OpenAPI check catches a response that no longer matches what the provider promised anyone. Pact
catches a change to something a consumer actually uses: a field the storefront reads cannot be renamed,
a field nobody reads can. Together they catch a breaking change before it ships, from both directions.

## Ideas worth being able to explain

- **Consumer-driven** means consumers write the contract and the provider proves it keeps it.
- **Contracts are not functional tests.** They check shape and agreement, not business rules.
- **A broker** (Pact Broker) stores contracts between teams and answers "can I deploy?". [CI](glossary.md#ci) here publishes the pacts to one and asks it before a deployment (`pnpm contract:broker`).
- **Messages have contracts too.** The notifications pact pins the `orders.confirmed` and
  `orders.rejected` events, topic included, without a running Kafka.

## Concept: the provider's promise

### What it is

A provider contract is a public description of an API: its addresses, its inputs and the shape of
every answer. OpenAPI is the common format. The test checks that the running service keeps to it.

### Why we need it

People build against the document. When the document and the service disagree, each new client
fails in its own way, and the service looks fine from the inside.

### Simple explanation

Generate the document from the same schemas the code uses to check requests. Then call the running
service and compare each real answer with the document. If somebody changes one side only, the
test says so.

### Analogy

The menu in a restaurant. If it says "with salad", the plate must have salad. The comparison stops
at change: a menu can be reprinted tomorrow, while clients of an API may use last year's copy.

### Diagram

```mermaid
flowchart LR
  Z[Schemas in the code] --> D[OpenAPI document]
  Z --> V[Request checks]
  S[Running service] --> R[Real answers]
  D --> C{Do they agree?}
  R --> C
  C -->|no| F[Fail: field and address]
```

### Real-world example

A travel site publishes that a price is a number. One rare answer sends it as text. Most clients
never notice, and one phone app stops working for some customers.

### Enterprise and production example

Teams compare the new document with the released one in each [pull request](glossary.md#pr). A removed field or a
new required input is marked as breaking, and needs a new version or a plan.

### In this repository

- [`openapi.spec.ts`](../../packages/data-framework/tests/http/openapi.spec.ts) checks real answers against the
  published document.
- [`api.ts`](../../apps/order-service/src/api.ts) holds the schemas from which the document is made.
- [`openapi-diff.ts`](../../packages/contract-tests/src/openapi-diff.ts) compares two versions of the
  document.

### When to use it and when not to

- Use it for any API with clients you do not control.
- Use it as the source for client code and documentation.
- Do not use it as the only check between two teams; it does not say what anyone really uses.

### Advantages and disadvantages

| Advantages                               | Disadvantages                               |
| ---------------------------------------- | ------------------------------------------- |
| One source for code, document and checks | Says nothing about who uses a field         |
| Finds drift on the first call            | Rare answers must be provoked to be checked |

### Common mistakes

1. Writing the document by hand. It is out of date within a month.
2. Checking only the successful answers. Errors have shapes too.
3. A schema that accepts everything, which makes every check pass.

### Best practices

- Prove that the checker can fail, with one wrong answer.
- Provoke each documented error at least once.
- Review the document as you review code.

### Production recommendations

Compare the document with the last release in every pull request, and stop breaking changes there.
Publish it at a fixed address.

### Told three ways

- **To a junior engineer:** the service must do what its own description says.
- **To a senior engineer:** generate the spec from runtime schemas, validate live responses, and
  diff versions for breaking changes.
- **In an interview:** "Our OpenAPI document is generated from the schemas that validate requests,
  so it cannot drift from the code. A spec then checks real responses against it. The last test in
  that file proves that the checker can fail."

### Questions

- **Interview:** What makes a change to an API breaking?
  <details><summary>Answer</summary>A client that worked before stops working: a removed field, a changed type, or a new required input.</details>
- **Coding:** Which file would you change to add an optional field to an order answer?
  <details><summary>Answer</summary>The schema in the service. The document follows from it.</details>
- **Scenario:** The document says `total` is a number and a client receives text. Which test should have failed?
  <details><summary>Answer</summary>The check of real answers against the document. Add the case that produced the text.</details>

## Concept: the consumer's need

### What it is

A consumer-driven contract is written by the team that calls the API. It lists only the requests
that team makes and the fields it reads. The provider then proves that it still meets each one.
Pact is a common tool for this.

### Why we need it

A provider cannot see who uses which field. Without that knowledge every change is a risk, so
either nothing changes or something breaks.

### Simple explanation

The consumer runs its real client code against a stand-in server. The tool records what was asked
and what was needed in a file. The provider replays that file against the real service. A field
that no consumer reads can be removed safely.

### Analogy

A shopping list. You do not ask the shop for its whole stock list; you say what you need. If the
shop drops something on nobody's list, no customer is hurt. The comparison stops at promises: a
shop does not check your list before it changes its shelves.

### Diagram

```mermaid
sequenceDiagram
  participant C as Consumer test
  participant M as Stand-in server
  participant P as Contract file
  participant S as Real provider
  C->>M: the client's real request
  M-->>C: the answer it needs
  M->>P: write down both
  P->>S: replay the request
  S-->>P: the answer must match
```

### Real-world example

A phone app reads only the name and price of a product. The shop's service wants to rename an
internal code. The contract shows at once that the app does not care.

### Enterprise and production example

A broker stores the contracts of many teams. Before a release, a pipeline asks it: "may this
version go live with what is there now?" The answer is yes or no, in seconds.

### In this repository

- [`storefront-client.ts`](../../packages/contract-tests/src/storefront-client.ts) is the real client that the consumer
  test runs.
- [`notifications.ts`](../../packages/contract-tests/src/notifications.ts) reads events; its contract needs no
  running Kafka.
- [`tests/provider`](../../packages/contract-tests/tests/provider) replays the contracts against the
  service.

### When to use it and when not to

- Use it when you know your consumers and can talk to them.
- Use it for messages as well as for HTTP calls.
- Do not use it for a public API with unknown clients; use the provider's promise there.
- Do not use it to test business rules.

### Advantages and disadvantages

| Advantages                            | Disadvantages                       |
| ------------------------------------- | ----------------------------------- |
| Shows exactly which change hurts whom | Both teams must run it              |
| Runs without the other team's service | Provider states take work to set up |

### Common mistakes

1. Copying a whole answer into the contract. Every small change then breaks it.
2. Exact values where only the type matters. Use matchers for ids and dates.
3. Testing a hand-made request instead of the real client code.

### Best practices

- List only the fields you read.
- Name provider states in business words, such as "an order is confirmed".
- Talk to the other team before a contract fails, not after.

### Production recommendations

Run the provider check in the provider's own pipeline, and ask "can I deploy?" before each
release.

### Told three ways

- **To a junior engineer:** the caller writes down what it needs, and the other side proves it.
- **To a senior engineer:** consumer-driven contracts give field-level usage; combine them with a
  provider spec for full cover.
- **In an interview:** "With Pact the consumer records what it needs and the provider replays it.
  I use matchers, so an id may change but a type may not. In this [repository](glossary.md#repository) a storefront and a
  notifications consumer have contracts, and the second one covers events without a running
  Kafka."

### Questions

- **Interview:** What does Pact catch that OpenAPI does not?
  <details><summary>Answer</summary>That a real consumer still depends on a field. OpenAPI only says what the provider promises.</details>
- **Coding:** Which matcher fits an order id, and which fits a status you depend on?
  <details><summary>Answer</summary>`uuid()` for the id, since any value will do, and `equal('confirmed')` for the status.</details>
- **Scenario:** The provider check fails after a rename that was agreed with one team. What now?
  <details><summary>Answer</summary>Another consumer still reads the old name. Send both names for a while, move that consumer, then remove the old one.</details>

## Exercises

1. For each change, say which check catches it: a removed field nobody reads; a number sent as
   text; a renamed event field.
2. Explain why the document is made from the schemas and not the other way round.
3. Find a provider state and describe what it sets up.

## Hands-on lab

Write the contracts without a stack, then run both sides with it. A correct result: the consumer
tests write the files, and the provider check passes.

```bash
npx pnpm test:contract:consumer                    # writes the pacts; no stack needed
npx pnpm stack:up && npx pnpm test:contract        # consumers, then the provider check
```

Then break the contract on purpose: in `apps/order-service/src/events.ts`, make `confirmedEvent` send
`totalCents` as a string, and run the provider check. Pact names the field and the reason. Put it back.

Then break the contract on purpose. In `apps/order-service/src/events.ts`, make `confirmedEvent` send
`totalCents` as a string, and run the provider check. Pact names the field and the reason. Put it
back.

## Mini project

Add a third consumer that needs only the status of an order. Write its test and contract. Then
rename a field it does not read, and show that its contract still passes.

## Quiz

`pnpm aiqa quiz --topic contracts` asks more questions on this subject. Three to start with:

1. Who writes a consumer-driven contract? <details><summary>Answer</summary>The team that calls the API.</details>
2. Why use matchers? <details><summary>Answer</summary>The contract then checks the type or format, not one exact value.</details>
3. Can an event have a contract? <details><summary>Answer</summary>Yes. The notifications contract covers two of them.</details>

## Flashcards

| Front             | Back                                     |
| ----------------- | ---------------------------------------- |
| Provider contract | What the API promises everyone           |
| Consumer contract | What one caller really needs             |
| Provider state    | The starting point one interaction needs |
| Matcher           | Checks type or format instead of a value |

## Summary

The provider's document says what is promised, and consumer contracts say what is used. Check
both, keep contracts small, and ask before you deploy.

## Revision

In a week, explain from memory which of the two contracts would catch a renamed field, and when.

## See also

- ADR [0011](../adr/0011-contracts-openapi-and-pact.md).
- [API testing](04-api-testing.md), for checks inside one team.
- Next: [Security](09-security.md).
