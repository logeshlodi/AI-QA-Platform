# Data and messaging

Chapter-template: v1

## About this chapter

- **Read time:** 45 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [API testing](04-api-testing.md) and
  [Docker 2: Compose](courses/docker/02-compose-volumes-networks-registries.md)
- **Learning objectives:** by the end you can
  - test an outcome that arrives later, without sleeping;
  - prove that a repeated message is handled once;
  - explain ordering, partitions and a message that blocks the ones behind it.

This guide tests a service through its database and its message broker. The system under test is
`apps/order-service`, and the tests are in `packages/data-framework/`.

## The system

An order arrives on the Kafka topic `orders.placed` (or over [HTTP](glossary.md#http), which publishes to the same topic).
The service validates it, stores it and reserves stock in Postgres in **one transaction**, writes an
audit trail to MongoDB, and publishes `orders.confirmed`, `orders.rejected` or, for an invalid message,
`orders.dlq`. [`docs/architecture.md`](../architecture.md) has the picture.

## Specs and what each one teaches

| Spec                        | The point                                                                                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `postgres/schema.spec.ts`   | Constraints tested directly, each in a rolled-back transaction; data-quality queries over every stored order                                                      |
| `mongodb/audit.spec.ts`     | A unique index makes audit writes idempotent; every document checked against a schema                                                                             |
| `kafka/topics.spec.ts`      | Three partitions per topic; the same key keeps messages in one partition, in order                                                                                |
| `flows/order-flow.spec.ts`  | Confirmed, rejected for stock (and no stock moves: all or nothing), unknown stock-keeping unit (SKU), a duplicate delivery processed once, four dead-letter cases |
| `flows/concurrency.spec.ts` | Orders listing the same products in opposite orders all go through, and stock adds up                                                                             |
| `http/orders-api.spec.ts`   | The HTTP front door: 202 Accepted, then the outcome read back                                                                                                     |
| `http/limits.spec.ts`       | Values the database cannot hold, and a bad message that must not stop the partition behind it                                                                     |

## Ideas worth being able to explain

- **Asynchronous outcomes need polling, not sleeping.** The specs publish, then
  `expect.poll(...)` until the outcome appears or a timeout says it never will.
- **At-least-once delivery means duplicates.** Kafka can deliver a message twice; the service must
  process it once. The duplicate-delivery test sends the same order twice and counts the effects.
- **Ordering is per partition.** Kafka orders messages only within a partition, and the key picks the
  partition. That is why the service keys every order event by order id.
- **A poison message.** A message that fails every time it is processed blocks everything behind it on
  its partition if the consumer stops on errors. A security scan with [OWASP](glossary.md#owasp)'s Zed Attack Proxy (ZAP) found one ([ADR](glossary.md#adr) 0013, `limits.spec.ts`).
- **Deadlocks under concurrency.** Two transactions locking the same rows in opposite orders deadlock.
  The service locks stock in SKU order, and retries the rare deadlock Postgres still reports (ADR 0008).
- **Tests share one stack**, so each creates its own products with random SKUs and cleans up after
  itself (the `stockProducts` [fixture](glossary.md#fixture)).

## Concept: messages that arrive twice

### What it is

At-least-once delivery means a broker [promises](glossary.md#promise) to deliver each message, but may deliver it more
than once. A consumer is idempotent when handling the same message twice has the same effect as
handling it once.

### Why we need it

Networks fail between "I did the work" and "I told the broker". The broker then sends the message
again. Without protection, a customer pays twice or stock drops twice.

### Simple explanation

Give each message an id. Before doing the work, check whether that id was already handled:

```ts
// A sketch of the idea; the service does this inside its database transaction.
if (await alreadyHandled(message.id)) return;
await reserveStock(message);
await markHandled(message.id);
```

The check, the work and the mark must succeed or fail together. That is what a database
transaction is for.

### Analogy

A lift button. Pressing it five times brings one lift. The comparison stops at memory: the lift
only knows the light is on, while a service must remember each order for a long time.

### Diagram

```mermaid
sequenceDiagram
  participant K as Broker
  participant S as Service
  participant D as Database
  K->>S: order 42
  S->>D: store order 42, reserve stock
  S--xK: confirmation is lost
  K->>S: order 42 again
  S->>D: order 42 exists already
  S-->>K: confirmed, nothing changed
```

### Real-world example

Your bank app hangs, so you press "Send" again. A good bank recognises the second request as the
same payment and moves the money once.

### Enterprise and production example

Payment providers ask callers to send an idempotency key with each request. Support teams then
replay a day of messages after an outage without fear, because repeats change nothing.

### In this repository

- [`order-flow.spec.ts`](../../packages/data-framework/tests/flows/order-flow.spec.ts) delivers one order twice and counts
  the effects.
- [`audit.spec.ts`](../../packages/data-framework/tests/mongodb/audit.spec.ts) relies on a unique index, so a
  repeated audit write changes nothing.
- [`events.ts`](../../apps/order-service/src/events.ts) builds the events that the service
  publishes.

### When to use it and when not to

- Use it for every consumer of a queue or topic.
- Use it for each [API](glossary.md#api) call that a client may retry.
- Do not use it for reads; asking twice already changes nothing.

### Advantages and disadvantages

| Advantages                        | Disadvantages                              |
| --------------------------------- | ------------------------------------------ |
| Retries become safe               | The service must store the ids it has seen |
| A day of messages can be replayed | The check adds a query to each message     |

### Common mistakes

1. Testing only the first delivery. The [bug](glossary.md#bug) lives in the second.
2. Checking for the id outside the transaction. Two copies can pass the check together.
3. Asserting that no error was raised, instead of counting the effects.

### Best practices

- Send the same message twice and compare the final state.
- Let a unique constraint in the database be the last guard.
- Use the business id, such as the order id, rather than a random one per send.

### Production recommendations

Track how many repeats arrive. Keep handled ids longer than the broker keeps messages, or a late
replay will slip through.

### Told three ways

- **To a junior engineer:** the same message can come twice, so doing it twice must be harmless.
- **To a senior engineer:** assume at-least-once; make the effect idempotent in one transaction,
  with a unique constraint as backstop.
- **In an interview:** "Kafka can deliver a message twice, so the consumer must be idempotent. I
  test it by sending the same order twice and counting orders and stock, not by checking for
  errors. In this [repository](glossary.md#repository) the order flow spec does exactly that."

### Questions

- **Interview:** What is the difference between at-least-once and exactly-once?
  <details><summary>Answer</summary>At-least-once may repeat a message. Exactly-once effects are usually built from at-least-once delivery plus an idempotent consumer.</details>
- **Coding:** Describe the [assertions](glossary.md#assertion) for a duplicate-delivery test.
  <details><summary>Answer</summary>One order row, stock reduced once, and one confirmation. Read each from the system, after polling for the outcome.</details>
- **Scenario:** Stock is wrong after a broker restart. Where do you look?
  <details><summary>Answer</summary>At repeated deliveries: search the log for the same order id handled twice.</details>

## Concept: ordering, partitions and poison messages

### What it is

A Kafka topic is split into partitions. Messages keep their order only inside one partition, and
the message key decides the partition. A poison message is one that fails every time it is
handled.

### Why we need it

Order matters when "created" must come before "cancelled". A poison message matters because the
consumer handles a partition in order: if it never gets past one message, everything behind it
waits.

### Simple explanation

Use the order id as the key, and all messages of one order go to the same partition, in order.
When a message can never succeed, move it to a side topic called a dead letter topic, note the
reason, and carry on.

### Analogy

Checkout lanes in a shop. Inside a lane the order is kept; between lanes it is not. One customer
with an unreadable item blocks the lane until staff take them aside. The comparison stops at
choice: customers pick a lane, while a key picks it for the message.

### Diagram

```mermaid
flowchart LR
  P[Producer] -->|key: order 1| A[Partition 0]
  P -->|key: order 2| B[Partition 1]
  A --> C[Consumer]
  B --> C
  C -->|handled| D[(Database)]
  C -->|can never succeed| X[Dead letter topic]
```

### Real-world example

A parcel with a torn label stops nobody at a good sorting centre. It goes to a separate desk with
a note, and the belt keeps moving.

### Enterprise and production example

Teams alert on two numbers: the size of the dead letter topic, and the lag of each consumer. A
growing lag on one partition only is the classic sign of a poison message.

### In this repository

- [`topics.spec.ts`](../../packages/data-framework/tests/kafka/topics.spec.ts) proves that one key stays in one
  partition, in order.
- [`limits.spec.ts`](../../packages/data-framework/tests/http/limits.spec.ts) sends a bad message and checks the
  ones behind it.
- [`concurrency.spec.ts`](../../packages/data-framework/tests/flows/concurrency.spec.ts) runs orders that lock the same
  products.
- ADR [0008](../adr/0008-parallel-partitions-ordered-locks.md) explains the parallel partitions.

### When to use it and when not to

- Use a key whenever messages about one thing must stay in order.
- Use a dead letter topic for messages that can never succeed.
- Do not use a dead letter topic for a short outage; retry those, since the message is fine.

### Advantages and disadvantages

| Advantages                                       | Disadvantages                      |
| ------------------------------------------------ | ---------------------------------- |
| Partitions give order and parallel work together | No order across partitions         |
| One bad message cannot stop the rest             | Someone must read the dead letters |

### Common mistakes

1. Expecting order across the whole topic.
2. Retrying a poison message for ever. The partition stands still.
3. Sending every failure to the dead letter topic, including a database that was away for a
   minute.

### Best practices

- Assert the order per key, never overall.
- Test the message after the bad one, not only the bad one.
- Store the reason with each dead letter.

### Production recommendations

Alert on dead letters and on consumer lag per partition. Write down who reads the dead letters and
how a repaired message is sent again.

### Told three ways

- **To a junior engineer:** same key, same lane, same order; a broken message goes aside so the
  lane keeps moving.
- **To a senior engineer:** choose the key for the ordering you need; separate transient faults
  from poison messages, and test what happens behind the failure.
- **In an interview:** "Kafka keeps order only within a partition, so we key events by order id. A
  message that can never succeed goes to a dead letter topic. I test the message behind it,
  because a security scan here once found a bad value that stopped the whole partition."

### Questions

- **Interview:** Why might one partition fall behind while the others are fine?
  <details><summary>Answer</summary>A poison message, or one very busy key. Compare the lag per partition and read the first message that is waiting.</details>
- **Coding:** Write the assertion that two events of one order arrive in order.
  <details><summary>Answer</summary>Read the events for that key, then expect their types to equal `['orders.placed', 'orders.confirmed']`.</details>
- **Scenario:** Orders stop at 14:00 and the service restarts every minute. What is likely?
  <details><summary>Answer</summary>A message that crashes the consumer and is read again after each restart. Move it aside and fix the handler.</details>

## Exercises

1. List the topics an order can end on, and what sends it there.
2. Explain why the service locks stock in the same order every time.
3. Find the spec that would fail if audit writes were not idempotent.

## Hands-on lab

Start the stack and run the data suites. A correct result: all specs pass, and the dashboard shows
confirmed and rejected orders while they run.

```bash
npx pnpm stack:up            # Postgres, MongoDB, Kafka, Keycloak, the service, Prometheus, Grafana
npx pnpm test:data
npx pnpm stack:test          # build, start, run in a container, stop: what CI does
```

Open Grafana at http://localhost:3000 while the suite runs: orders by outcome, processing time.

## Mini project

Write a spec that places five orders for a product with stock for three. Poll for the outcomes.
Check that three are confirmed, two are rejected and the stock is zero.

## Quiz

`pnpm aiqa quiz --topic data` asks more questions on this subject. Three to start with:

1. Why poll and not sleep? <details><summary>Answer</summary>The outcome arrives at an unknown time; polling waits only as long as needed.</details>
2. What decides the partition of a message? <details><summary>Answer</summary>Its key.</details>
3. What does idempotent mean? <details><summary>Answer</summary>Doing it twice has the same effect as doing it once.</details>

## Flashcards

| Front             | Back                                       |
| ----------------- | ------------------------------------------ |
| At-least-once     | Delivered for sure, perhaps more than once |
| Idempotent        | A repeat changes nothing                   |
| Partition         | A lane of a topic; order is kept inside it |
| Dead letter topic | Where messages go that can never succeed   |

## Summary

Poll for outcomes. Expect repeats and prove they are harmless. Rely on order only within a key,
and test what happens behind a bad message.

## Revision

In a week, explain to a colleague why a duplicate order must be tested by counting effects.

## See also

- [Contracts](08-contracts.md), for the shape of the events.
- [Testing types 2](courses/testing-types/02-performance-load-chaos.md), for killing the broker on purpose.
- Next: [Performance](07-performance.md).
