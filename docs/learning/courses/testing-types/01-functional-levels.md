# Testing types 1: unit to end to end

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Beginner to intermediate
- **Prerequisites:** [Frameworks and concepts](../../level-0/10-frameworks-and-concepts.md)
- **Learning objectives:** by the end you can
  - explain unit and mutation testing, and find both in this [repository](../../glossary.md#repository);
  - tell integration, component and database tests apart;
  - explain [API](../../glossary.md#api), contract and [end-to-end](../../glossary.md#e2e) tests, and when each is the right level.

This course explains each kind of testing and points to where this repository does it.
[`docs/testing-types.md`](../../../testing-types.md) is the full list, about a hundred rows, and a test
checks every path in it on each [CI](../../glossary.md#ci) run.

## Concept: unit and mutation testing

### What it is

A **[unit test](../../glossary.md#unit-test)** checks one small piece of code (a function, a class) on its own, in milliseconds, with no
browser, network or database. **Mutation testing** checks the unit tests themselves: a tool changes the
code in small ways (a `<` to `<=`, a condition to `true`) and reruns the tests. A test suite that still
passes has missed a [bug](../../glossary.md#bug) it should catch. The share of changes caught is the **mutation score**.

### Why we need it

Unit tests are the fastest feedback: hundreds run in seconds on every save. Code coverage only says a line
ran; mutation testing says whether a test would notice the line being wrong.

### Simple explanation

```ts
// A unit test (Vitest): one pure function, inputs and an expected output.
import { describe, expect, it } from 'vitest';
import { rrf } from '../src/search'; // packages/rag-engine

describe('reciprocal rank fusion', () => {
  it('ranks an id found in both lists first', () => {
    expect(
      rrf([
        ['a', 'b'],
        ['b', 'c'],
      ])[0]?.id,
    ).toBe('b');
  });
});
```

```bash
pnpm test:unit       # every package's unit tests
pnpm test:mutation   # Stryker: reports/mutation/mutation.html
```

### Analogy

Unit tests are checking each ingredient before you cook. Mutation testing is a friend secretly swapping
salt for sugar to see whether your tasting would catch it.

### Diagram

```mermaid
flowchart LR
  CODE[code] --> M["Stryker: change one thing (a mutant)"]
  M --> RUN[run the unit tests]
  RUN --> K{tests fail?}
  K -- yes --> KILLED["mutant killed: the tests noticed"]
  K -- no --> SURV["mutant survived: a missed bug"]
```

### Real-world example

A team had 95 % line coverage on a discount calculator. Mutation testing showed that changing `>=` to `>`
in the threshold check was never noticed: no test used the exact threshold. One boundary test killed it.

### Enterprise and production example

Teams run unit tests on every [commit](../../glossary.md#commit) as the first gate. They run mutation testing nightly or weekly on the code
where a missed bug costs most, with a score threshold that only goes up.

### In this repository

- Unit tests live in each package's `tests/` folder (Vitest), for example `packages/self-healing-engine/tests`
  and `packages/reporting-engine/tests`, and run in CI's `quality` job.
- `stryker.config.mjs` targets the self-healing engine, the triage rules and the [RAG](../../glossary.md#rag) search, citation
  check and evals. Its comment explains why: a missed bug there passes a test that should fail, or shows
  a made-up answer. `mutation.yml` runs it.
- AGENTS.md asks for a unit test for any logic with branches.

### When to use it and when not to

- Unit tests for every function with logic: parsing, scoring, rules.
- Mutation testing on the most important logic, not the whole repository (it is slow).
- Not unit tests that mock so much they test the mocks.

### Advantages and disadvantages

| Advantages                       | Disadvantages                                       |
| -------------------------------- | --------------------------------------------------- |
| Fast, precise, run on every save | Miss problems between parts (wiring, configuration) |
| Mutation score shows weak tests  | Mutation runs take minutes to hours                 |

### Common mistakes

1. Tests that assert nothing, so coverage is high and the mutation score is low.
2. Unit tests that call the network.
3. Mutation testing everything, so nobody reads the report.

### Best practices

- One behaviour per test, named for it.
- [Boundary values](../../glossary.md#boundary-value-analysis): the exact limit, one below, one above.

### Production recommendations

Gate merges on unit tests, track the mutation score of the important packages as a trend, and add a test
for each surviving mutant that matters.

### Told three ways

- **To a junior engineer:** a unit test checks one small piece of code quickly; mutation testing checks the tests.
- **To a senior engineer:** Vitest per package as the first gate, Stryker on the high-cost logic, survivors
  turned into tests.
- **In an interview:** "Every package has Vitest unit tests in CI's first job. Stryker mutates the healing
  engine, the triage rules and the RAG search and citation checks, where a missed bug costs most, and we
  add tests for the mutants that survive."

### Questions

- **Interview:** What does a surviving mutant mean?
  <details><summary>Answer</summary>The code was changed and no test failed: a bug the tests would miss.</details>
- **Coding:** Run the unit tests of one file.
  <details><summary>Answer</summary>`pnpm test:unit -- packages/rag-engine/tests/retrieval.test.ts`</details>
- **Scenario:** Coverage is 95 % but bugs slip through. What do you try?
  <details><summary>Answer</summary>Mutation testing, to find code whose tests do not really check it.</details>

## Concept: integration, component and database tests

### What it is

An **integration test** checks that two or more real parts work together: the service and Postgres, a
producer and Kafka. A **component test** checks one component on its own through its public [interface](../../glossary.md#interface):
a React component in a browser, or one service with its own database but nothing else. A **database test**
checks the database itself: migrations, constraints, indexes.

### Why we need it

Many bugs live between parts. A query works on SQLite and fails on Postgres; a message has a field
the consumer does not expect; a migration cannot roll back. Unit tests cannot see them.

### Simple explanation

```ts
// An integration test: the real order service, the real Postgres (from the Docker stack).
test('an order reserves stock in Postgres', async ({ orders, db }) => {
  const order = await orders.create({ sku: 'BACKPACK', quantity: 2 });
  await expect.poll(() => db.stockOf('BACKPACK')).toBe(initialStock - 2);
  expect(order.status).toBe('confirmed');
});
```

### Analogy

Unit tests check each part of a bicycle. A component test checks the gears as one unit. An integration
test checks the gears turn the wheel. A database test checks the frame's welds.

### Diagram

```mermaid
flowchart TB
  U["unit: one function"] --> C["component: one service or one React component"]
  C --> I["integration: service + Postgres, Kafka, RabbitMQ, MongoDB"]
  I --> D["database: migrations, constraints, schema"]
```

### Real-world example

A team's order code passed every unit test with a mocked repository. In [production](../../glossary.md#production) two orders for the
last item both succeeded, because the real query had no lock. An integration test with parallel orders
against Postgres found it.

### Enterprise and production example

Teams run integration tests against real dependencies in containers (not mocks) and test migrations up and
down on every change. They keep component tests per service so a team can test its service alone.

### In this repository

- Integration: `packages/data-framework/tests/postgres`, `mongodb`, `kafka` and `rabbitmq`, against the
  Docker stack, in CI's `data` job. `tests/flows/concurrency.spec.ts` checks parallel orders against one
  stock.
- Component: `packages/dashboard/tests` (React components, per story, `ci.yml#components`) and
  `apps/order-service/tests/component` (the service with only its own Postgres).
- Database: `tests/postgres/migrations.spec.ts` (up and down) and `schema.spec.ts` (constraints).
- [ADR](../../glossary.md#adr) 0005 explains why the stack is Docker Compose and not Testcontainers.

### When to use it and when not to

- Integration tests for every boundary with a real system: database, broker, other service.
- Component tests when a team needs to test its part alone.
- Not integration tests for logic a unit test can cover.

### Advantages and disadvantages

| Advantages                                        | Disadvantages                         |
| ------------------------------------------------- | ------------------------------------- |
| Find the bugs between parts                       | Slower; need the dependencies running |
| Real databases catch real query and lock problems | Shared state between tests needs care |

### Common mistakes

1. Mocking the database in an "integration" test.
2. Tests that depend on data another test left.
3. Never testing a migration's way back.

### Best practices

- Fresh data per test; clean up in the [fixture](../../glossary.md#fixture).
- Wait for named conditions (`expect.poll`) for anything asynchronous.

### Production recommendations

Run integration suites on every [pull request](../../glossary.md#pr) against the same images as production, and test
migrations in both directions before every release.

### Told three ways

- **To a junior engineer:** check that the parts work together, with the real database.
- **To a senior engineer:** real dependencies in containers, component tests per service, migrations
  up and down, concurrency tests for shared resources.
- **In an interview:** "Our data suites run against real Postgres, MongoDB, Kafka and RabbitMQ in the
  Docker stack, including parallel orders against one stock. The order service has component tests with
  only its own Postgres, and migrations are tested up and down."

### Questions

- **Interview:** Component or integration test?
  <details><summary>Answer</summary>A component test checks one part alone; an integration test checks parts together.</details>
- **Coding:** Run the data suites.
  <details><summary>Answer</summary>`pnpm stack:up` then `pnpm test:data`.</details>
- **Scenario:** Two customers both bought the last item. Which test finds it?
  <details><summary>Answer</summary>An integration test sending parallel orders against one stock, on the real database.</details>

## Concept: API, contract and end-to-end tests

### What it is

An **API test** sends requests to a service's interface ([REST](../../glossary.md#rest), GraphQL, [SOAP](../../glossary.md#soap), gRPC) and checks the
responses. A **contract test** checks that a consumer and a provider agree on that interface, without
running both together. The consumer records what it expects (Pact), the provider proves it delivers it.
An **end-to-end** (E2E) test drives the whole system as a user does, through the browser.

### Why we need it

API tests are fast and precise about behaviour. Contract tests catch a breaking change before it reaches
a shared environment. End-to-end tests prove a user's journey works, which nothing else proves.

### Simple explanation

```ts
// API: status, then the body checked against its zod schema, then the behaviour.
test('a booking can be created and read back', async ({ adminBookings }) => {
  const original = new BookingBuilder().withGuest('Logesh', 'Chain').build();
  const response = await adminBookings.create(original);
  expect(response.status()).toBe(200);
  const created = expectSchema(createdBookingSchema, await response.json());
  expect(expectSchema(bookingSchema, await (await adminBookings.get(created.bookingid)).json())).toEqual(
    original,
  );
});

// End to end: a customer's journey through the page objects.
test('a customer buys two products', async ({ checkoutFlow, checkoutPage }) => {
  await checkoutFlow.toOverview(['Sauce Labs Backpack', 'Sauce Labs Bike Light']);
  await expect(checkoutPage.subtotal).toHaveText('Item total: $39.98');
});
```

### Analogy

An API test checks the shop's till directly. A contract test checks the supplier and the shop agree on
the order form. An end-to-end test is a mystery shopper walking in and buying something.

### Diagram

```mermaid
flowchart LR
  E2E["end to end: browser, whole system (few, slow)"] --> API["API: one service's interface (many, fast)"]
  API --> CT["contract: consumer and provider agree (Pact)"]
  CT --> P1[consumer test records expectations]
  CT --> P2[provider verifies them]
```

### Real-world example

A provider team renamed a field from `total` to `amount`. Their own tests passed; the storefront broke in
the shared environment a day later. A consumer contract would have failed the provider's build first.

### Enterprise and production example

Teams keep many API tests, and contract tests between every pair of services with a broker and
`can-i-deploy` checks. They keep a small set of end-to-end journeys for the paths that make money.

### In this repository

- API: `packages/api-framework/tests/restful-booker` (REST), `graphql`, `soap`, and gRPC in
  `packages/data-framework/tests/grpc`; schema checks against OpenAPI in `tests/http/openapi.spec.ts`.
- Contract: `packages/contract-tests` with consumer pacts ([HTTP](../../glossary.md#http) and Kafka messages), provider
  verification, a Pact Broker with `can-i-deploy`, and breaking-change checks for OpenAPI and AsyncAPI.
- End to end: `packages/playwright-framework/tests/journeys` (SauceDemo) and
  `apps/web/tests/e2e` (this repository's own web app, signed in through Keycloak).
- `docs/testing-pyramid.md` shows how many of each the repository keeps.

### When to use it and when not to

- API tests for most behaviour checks.
- Contract tests wherever two teams or services share an interface.
- End-to-end tests for the few journeys users cannot live without.

### Advantages and disadvantages

| Advantages                                     | Disadvantages                                     |
| ---------------------------------------------- | ------------------------------------------------- |
| API: fast and precise; E2E: proves the journey | E2E: slow and more fragile                        |
| Contracts catch breaking changes early         | Contracts need both teams to keep them up to date |

### Common mistakes

1. Testing every rule end to end.
2. API tests that assert only the status code.
3. Contracts that list every field, so any change breaks them.

### Best practices

- Assert what the user or consumer depends on, not everything.
- Validate every response body against a schema; then assert the behaviour.

### Production recommendations

Keep the [pyramid](../../glossary.md#test-pyramid) shape: many unit and API tests, contracts between services, few end-to-end journeys.
Run `can-i-deploy` before every release.

### Told three ways

- **To a junior engineer:** API tests check a service; E2E tests check the whole app like a user.
- **To a senior engineer:** API tests that check every body against a schema, Pact consumer and provider
  contracts with a broker, a few E2E journeys.
- **In an interview:** "We test REST, GraphQL, SOAP and gRPC at the API level, checking every
  response body against a [zod](../../glossary.md#zod) schema. Pact covers the storefront's HTTP calls and the notification messages, verified against
  the order service. E2E covers the checkout journeys in three browsers."

### Questions

- **Interview:** What does a contract test catch that an API test does not?
  <details><summary>Answer</summary>A provider change that breaks what a consumer depends on, before they run together.</details>
- **Coding:** How does a Restful-Booker spec check a response body here?
  <details><summary>Answer</summary>`expectSchema(bookingSchema, await response.json())`, which fails with the field's name.</details>
- **Scenario:** A field rename broke the storefront a day later. What would have caught it?
  <details><summary>Answer</summary>A consumer contract verified in the provider's build.</details>

## Exercises

1. Pick five rows of `docs/testing-types.md` and open each example path.
2. Sort ten tests you know into unit, integration, component, API, contract and E2E.

## Hands-on lab

Run `pnpm test:mutation` (it takes a while), open `reports/mutation/mutation.html`, and read one
surviving mutant. Write the test that would kill it.

## Mini project

For a feature of your choice, write one test at each level (unit, API, E2E) and say what each catches
that the others do not.

## Quiz

1. What does mutation testing measure? <details><summary>Answer</summary>Whether the tests notice small changes to the code.</details>
2. Which package holds the Pact tests? <details><summary>Answer</summary>`packages/contract-tests`.</details>
3. Where are the SauceDemo journeys? <details><summary>Answer</summary>`packages/playwright-framework/tests/journeys`.</details>

## Flashcards

| Front            | Back                                        |
| ---------------- | ------------------------------------------- |
| Unit test        | One small piece of code, alone, fast        |
| Mutation score   | Share of code changes the tests catch       |
| Integration test | Real parts working together                 |
| Contract test    | Consumer and provider agree on an interface |
| End-to-end test  | The whole system, as a user                 |

## Summary

Unit tests check small pieces fast, and mutation testing checks the unit tests. Integration, component
and database tests catch the bugs between parts. API tests check behaviour precisely, contracts keep
services in agreement, and a few end-to-end journeys prove the whole works.

## Revision

In a week, name one example path in this repository for each type in this chapter.

## See also

- Next in the course: Testing types 2, performance, load and chaos.
- [`docs/testing-types.md`](../../../testing-types.md) and [`docs/testing-pyramid.md`](../../../testing-pyramid.md).
