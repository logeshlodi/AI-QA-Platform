# API testing

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Playwright 5: the network](courses/playwright/05-the-network.md) and the types
  lessons of the [TypeScript course](courses/typescript/README.md)
- **Learning objectives:** by the end you can
  - check the whole shape of a response, and not only one field;
  - write a test that owns its data on a shared system;
  - explain why a status code alone proves little.

This guide covers [REST](glossary.md#rest), GraphQL and [SOAP](glossary.md#soap) tests in `packages/api-framework/`. It shows how to keep
them independent of shared data that changes without warning.

## The pieces

| File                              | What it does                                                                                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/fixtures.ts`                 | `bookings` (anonymous), `adminBookings` (already authenticated), `countries` (GraphQL), `calculator` (SOAP), all on [Playwright](glossary.md#playwright)'s `request` context |
| `src/clients/booking.client.ts`   | One method per endpoint; specs never build [URLs](glossary.md#url) or headers                                                                                                |
| `src/builders/booking.builder.ts` | Valid data by default, one field overridden per test                                                                                                                         |
| `src/schemas/booking.schema.ts`   | [zod](glossary.md#zod) schemas: the runtime check and the [TypeScript](glossary.md#typescript) type from one definition                                                      |
| `src/schemas/expect-schema.ts`    | `expectSchema(schema, body)`: one failure listing every wrong field                                                                                                          |

## Specs and what each one teaches

| Spec                                    | The point                                                                                                                                                                                    |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `restful-booker/auth.spec.ts`           | A token from credentials; bad credentials refused in the body, not by status code; writes without a token forbidden                                                                          |
| `restful-booker/booking-crud.spec.ts`   | Create, read, update, patch, delete one booking, each step using the id the last returned (chaining); filtering; [data-driven](glossary.md#data-driven-testing) cases; 404 for an unknown id |
| `restful-booker/generated-data.spec.ts` | A booking generated from the schema (optionally by a local model) is accepted and reads back unchanged                                                                                       |
| `graphql/countries.spec.ts`             | Variables; an unknown code is data (`null`), not an error; an invalid query is reported in `errors` with [HTTP](glossary.md#http) 200                                                        |
| `soap/calculator.spec.ts`               | Building an envelope, parsing the [XML](glossary.md#xml) answer, escaping special characters                                                                                                 |

## Ideas worth being able to explain

- **A test owns its data.** Restful-Booker is public and resets to ten records every ten minutes, so
  every spec creates the booking it needs and never assumes an id exists (lab 07).
- **Status codes lie in both directions.** Restful-Booker reports bad credentials with a 200 and a
  reason in the body; GraphQL reports a broken query with a 200 and an `errors` array. Assert on the
  body, not just the status.
- **Validate the shape, not just a field.** `expectSchema` checks the whole response, so a renamed or
  missing field fails the test even when the field you were asserting on is still there.
- **Clients and builders are why the specs read like requirements.** A spec says "create a booking for
  two nights", not "send this [JSON](glossary.md#json) to that URL".

## Where API testing goes further in this repo

The order service (guide 06) adds an [API](glossary.md#api) we control, with an OpenAPI document checked on every response
(guide 08) and OAuth 2.0 tokens from Keycloak (guide 09).

## Concept: validating the whole response

### What it is

Response validation compares the full body with a schema: which fields exist, their types, and
which may be missing. In TypeScript, one zod schema gives both the check and the type.

### Why we need it

A test that reads one field misses every other change. A renamed field, a number that became a
string or an error body with status 200 all pass unnoticed until a customer meets them.

### Simple explanation

Describe the shape once, then check every answer against it:

```ts
const booking = z.object({
  firstname: z.string(),
  totalprice: z.number(),
  depositpaid: z.boolean(),
});

expectSchema(booking, await response.json());
```

The failure lists every wrong field at once, so one run shows the whole problem.

### Analogy

Checking a delivery against the order form. You do not only look for the one item you wanted; you
tick every line. The comparison stops at meaning: the form can say "one lamp" and the lamp can
still be broken.

### Diagram

```mermaid
flowchart LR
  R[Response] --> S{Status as expected?}
  S -->|yes| Z{Body matches the schema?}
  Z -->|yes| V[Check the values that matter]
  S -->|no| F[Fail with the body]
  Z -->|no| F2[Fail with every wrong field]
```

### Real-world example

Suppose a weather app reads `temp`. The provider renames it to `temperature`. Every call still answers
200, and the app shows a blank. A schema check fails on the first run.

### Enterprise and production example

Services with many consumers validate responses in tests and also at run time, at the edge. A bad
body from a partner then stops there, with the partner's name in the log.

### In this repository

- [`expect-schema.ts`](../../packages/api-framework/src/schemas/expect-schema.ts) reports every wrong field in one
  failure.
- [`booking.schema.ts`](../../packages/api-framework/src/schemas/booking.schema.ts) gives the check and the type from one
  definition.
- [`countries.spec.ts`](../../packages/api-framework/tests/graphql/countries.spec.ts) shows an error that arrives with
  status 200.

### When to use it and when not to

- Use it on every response a test reads.
- Use it at each border where data enters your code.
- Do not use it to check business rules; a valid shape can carry a wrong price.

### Advantages and disadvantages

| Advantages                                | Disadvantages                               |
| ----------------------------------------- | ------------------------------------------- |
| One check covers every field              | The schema must follow each planned change  |
| The type and the check cannot drift apart | A schema that is too loose accepts anything |

### Common mistakes

1. Asserting only the status. Some services report a failure with 200 and a reason in the body.
2. Marking every field optional to make a red test green. The schema then checks nothing.
3. Copying the schema from one sample answer, without asking which fields can be missing.

### Best practices

- Prove that the schema can fail: feed it one bad body in a [unit test](glossary.md#unit-test).
- Check the shape first, then the two or three values that matter.
- Print the body when a call fails.

### Production recommendations

Fail on a missing or mistyped field. Decide as a team what to do with unknown extra fields, since
most changes that add a field are safe.

### Told three ways

- **To a junior engineer:** check the whole answer, not just the bit you use.
- **To a senior engineer:** one schema for runtime check and static type; validate at boundaries,
  keep semantic [assertions](glossary.md#assertion) separate, and test the schema itself.
- **In an interview:** "I validate every response against a zod schema, so a renamed field fails
  even when the test does not use it. I do not trust the status alone: GraphQL sends errors with 200. Then I assert the few values that matter."

### Questions

- **Interview:** Why is a 200 not enough?
  <details><summary>Answer</summary>The body can still hold an error or the wrong shape. GraphQL reports a broken query with 200 and an `errors` list.</details>
- **Coding:** Write a schema for `{ id: 7, tags: ["a"] }` where `tags` may be missing.
  <details><summary>Answer</summary>`z.object({ id: z.number(), tags: z.array(z.string()).optional() })`</details>
- **Scenario:** All API tests are green and the app shows an empty price. What was missing?
  <details><summary>Answer</summary>A check of the full body. The field was renamed or changed type, and no test read it.</details>

## Concept: a test that owns its data

### What it is

A test owns its data when it creates every record it reads, with values nobody else uses, and
removes them afterwards.

### Why we need it

Shared systems change under you. Another tester edits the record, a job resets the database, or
two test runs meet. A test that expects record 1 to exist is waiting to fail.

### Simple explanation

Build a valid record with a builder, change only the field the test is about, and keep the id you
get back:

```ts
const booking = new BookingBuilder().withPrice(0).build();
const created = await (await bookings.create(booking)).json();
const answer = await bookings.get(created.bookingid);
expect(await answer.json()).toEqual(booking);
```

### Analogy

Bringing your own cup to an office kitchen. You always know it is clean and where it is. The
comparison stops at sharing: some things, like the oven, there is only one of.

### Diagram

```mermaid
sequenceDiagram
  participant T as Test
  participant A as Shared API
  T->>A: create a booking with unique values
  A-->>T: id 5123
  T->>A: read booking 5123
  A-->>T: the same values
  T->>A: delete booking 5123
```

### Real-world example

A public demo API is reset every ten minutes. Tests that use "booking 1" pass or fail by the
clock. Tests that create their own booking do not care.

### Enterprise and production example

Teams that share a staging system give each run a prefix, such as the build number. A nightly job
removes old records with that prefix, so failed runs leave nothing behind.

### In this repository

- [`booking.builder.ts`](../../packages/api-framework/src/builders/booking.builder.ts) makes a valid booking and changes one
  field.
- [`booking-crud.spec.ts`](../../packages/api-framework/tests/restful-booker/booking-crud.spec.ts) creates, reads, changes and deletes
  its own booking.
- `pnpm aiqa data order --count 2 --seed 7` prints seeded data; the same seed gives the same data.

### When to use it and when not to

- Use it on every system that other people or jobs also use.
- Use it with a seed, so a failure can be replayed.
- Do not use it for fixed reference data, such as a list of countries; read that and check it.

### Advantages and disadvantages

| Advantages                              | Disadvantages                            |
| --------------------------------------- | ---------------------------------------- |
| No clash with other tests or people     | Each test makes extra calls              |
| A failure can be replayed from its seed | Needs a way to create and delete records |

### Common mistakes

1. Relying on an id that "always exists".
2. Random values with no seed. The failure cannot be repeated.
3. Deleting at the end of the test body, where a failure skips it.

### Best practices

- Keep a builder that is valid by default.
- Name the one field the test is about; let the builder fill in the rest.
- Use the id the service returned, never one you guessed.

### Production recommendations

Print the seed with every run. Clean up in [fixtures](glossary.md#fixture), and have a scheduled job for what a crash
leaves behind.

### Told three ways

- **To a junior engineer:** make your own record, use it, then remove it.
- **To a senior engineer:** builders plus seeded generators give independent, replayable tests;
  clean-up belongs to the fixture, with a sweep for crashes.
- **In an interview:** "Each test creates the data it needs through a builder and uses the id it
  gets back. The values come from a seed, so I can replay a failure. The booking specs in this
  [repository](glossary.md#repository) work this way because the public API resets every ten minutes."

### Questions

- **Interview:** Why use a builder and not a JSON file?
  <details><summary>Answer</summary>The test shows only the field that matters, and a new required field is added in one place.</details>
- **Coding:** Create two bookings that differ only in price.
  <details><summary>Answer</summary>Call the builder twice with the same seed, and set a different price each time.</details>
- **Scenario:** Tests fail only when two pipelines run together. What do you suspect?
  <details><summary>Answer</summary>They share records or names. Give every run unique values.</details>

## Exercises

1. Find an answer in these specs whose status says success and whose body says failure.
2. Add one wrong type to a sample body and read what `expectSchema` prints.
3. List the data a login test needs, and say who should create each piece.

## Hands-on lab

Run the API suite and print seeded data. A correct result: all specs pass, and running the second
command twice prints the same two orders.

```bash
npx pnpm test:api
npx pnpm aiqa data order --count 2 --seed 7      # seeded test data; the same seed gives the same data
```

## Mini project

Choose a public test API. Write a client with two methods, a schema and a builder. Then write
three specs that create their own data and still pass when run in any order.

## Quiz

`pnpm aiqa quiz --topic api` asks more questions on this subject. Three to start with:

1. What does `expectSchema` do better than one `expect`? <details><summary>Answer</summary>It checks every field and lists all the wrong ones.</details>
2. What is request chaining? <details><summary>Answer</summary>Using an id from one answer in the next request.</details>
3. Why print the seed? <details><summary>Answer</summary>So that a failure can be replayed with the same data.</details>

## Flashcards

| Front    | Back                                                  |
| -------- | ----------------------------------------------------- |
| Schema   | The agreed shape of a body                            |
| Builder  | Makes a valid record and lets a test change one field |
| Chaining | Each call uses what the last one returned             |
| Seed     | The number that repeats generated data                |

## Summary

Check the body as well as the status. Validate the whole shape, then the values that matter.
Create your own data, keep the seed, and clean up in a fixture.

## Revision

In a week, write from memory a schema for a booking and the three steps of a test that owns its
data.

## See also

- [Contracts](08-contracts.md), for shapes agreed between teams.
- [Data and messaging](06-data-and-messaging.md), for an API we control.
- Next: [Self-healing and AI](05-self-healing-and-ai.md).
