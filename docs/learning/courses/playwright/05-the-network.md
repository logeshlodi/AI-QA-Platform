# Playwright 5: the network

Chapter-template: v1

## About this chapter

- **Read time:** 45 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Playwright 4: debugging and reports](04-debugging-and-reports.md); what an [API](../../glossary.md#api) is
  ([glossary](../../glossary.md#api))
- **Learning objectives:** by the end you can
  - intercept a page's requests to observe, change, fake or block them, and replay a recorded [HAR file](../../glossary.md#har);
  - test [REST](../../glossary.md#rest) and GraphQL APIs with [Playwright](../../glossary.md#playwright)'s request context, and combine API and [UI](../../glossary.md#ui) steps;
  - fake a WebSocket server to test a real-time screen.

## Concept: intercepting and mocking requests

### What it is

`page.route(url, handler)` catches the requests a page sends. The handler decides what happens to
each one: let it through (`route.continue()`), change it, answer it with made-up data
(`route.fulfill()`), or fail it (`route.abort()`). A **HAR file** (an [HTTP](../../glossary.md#http) Archive) records real traffic
so a test can replay it later with `page.routeFromHAR()`.

### Why we need it

Some states are hard to reach on a real server: an empty list, a server error, a slow answer, a rare
data value. Mocking lets a test show the page in those states, every time, without changing the
server.

### Simple explanation

```ts
// Answer with made-up data.
await page.route('**/api/fruits', (route) => route.fulfill({ json: [{ name: 'Jackfruit', id: 1 }] }));

// Change the real answer on its way to the page.
await page.route('**/api/fruits', async (route) => {
  const response = await route.fetch();
  const fruits = await response.json();
  await route.fulfill({ response, json: [...fruits, { name: 'Test fruit', id: 100000 }] });
});

// Fail it, to see how the page copes.
await page.route('**/api/fruits', (route) => route.abort());
```

Register the route **before** the page sends the request, usually before `page.goto`.

### Analogy

A stage play's prop department. When the script needs a letter that says "you have won", nobody waits
for a real lottery; the props team hands over a letter with exactly those words. The actors (the page)
react as they would to the real thing.

### Diagram

```mermaid
sequenceDiagram
  participant Page
  participant Route as page.route handler
  participant Server
  Page->>Route: GET /api/fruits
  alt fulfill
    Route-->>Page: made-up JSON
  else fetch, then fulfill
    Route->>Server: real request
    Server-->>Route: real JSON
    Route-->>Page: changed JSON
  else abort
    Route-->>Page: network error
  end
```

### Real-world example

A banking app must show "We could not load your accounts" when the accounts API fails. Nobody can make
the real API fail on demand, so a test aborts that one request and checks the message.

### Enterprise and production example

Teams mock third-party services they do not own (payments, maps, analytics) in UI tests, and keep a
smaller set of [end-to-end](../../glossary.md#e2e) tests against the real services. HAR files capture a realistic session once,
are cleaned of personal data, and replay in [CI](../../glossary.md#ci) with no network.

### In this repository

- [`tests/features/network-mocking.spec.ts`](../../../../packages/playwright-framework/tests/features/network-mocking.spec.ts):
  observe a response, fulfil with made-up data, change the real response, and abort.
- [`tests/features/har.spec.ts`](../../../../packages/playwright-framework/tests/features/har.spec.ts):
  record a HAR, edit it, and replay it.
- [`tests/features/request-modification.spec.ts`](../../../../packages/playwright-framework/tests/features/request-modification.spec.ts):
  change a request on its way out with `route.continue()`, its headers, method, body and [URL](../../glossary.md#url).
- [Lab 06](../../../../packages/examples/labs/06-late-route): a mock registered after the request was sent.

### When to use it and when not to

- Mock to reach states the real server will not give on demand: errors, empty data, slowness.
- Mock services you do not own, in UI tests.
- Do not mock the API you are testing: then you only test your mock. Keep real end-to-end tests too.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                              |
| --------------------------------------------- | ---------------------------------------------------------- |
| Any state, every time, with no server changes | A mock can drift from the real API and hide a real break   |
| Fast and independent of other teams' servers  | A wrong URL pattern silently lets the real request through |

### Common mistakes

1. Registering the route after `page.goto`, when the request has already gone (lab 06).
2. A URL pattern that does not match, so the test quietly uses the real server.
3. Mock data that no longer matches the real API's shape.

### Best practices

- Check the mock was used: wait for the request, or assert on data only the mock returns.
- Keep mock data valid against the API's schema (the contract tests help here).
- Prefer `route.fetch()` then change one field, so the rest stays real.

### Production recommendations

Keep a contract between consumer and provider (Pact, chapter 8 of the learning path), so mocked
responses cannot drift unnoticed. Strip tokens and personal data from recorded HAR files before
committing them.

### Told three ways

- **To a junior engineer:** `page.route` lets a test answer the page's requests itself.
- **To a senior engineer:** route to observe, modify, fulfil or abort; register before navigation;
  guard mocks against drift with contracts.
- **In an interview:** "I use page.route to reach states the server will not give on demand, errors,
  empty data and slow answers, and HAR replay for realistic offline runs. I register routes before
  navigation, as lab 06 here teaches, and keep contracts so mocks cannot drift."

### Questions

- **Interview:** `route.fulfill` or `route.continue`?
  <details><summary>Answer</summary>`fulfill` answers the request yourself; `continue` sends it on,
  optionally changed.</details>
- **Coding:** Make every image request fail.
  <details><summary>Answer</summary>`await page.route('**/*.{png,jpg,jpeg}', (r) => r.abort());`</details>
- **Scenario:** A mocked test passes, but the page shows real data. Why?
  <details><summary>Answer</summary>The route was registered too late or its pattern did not match.</details>

## Concept: API testing with the request context

### What it is

Playwright can send HTTP requests without a browser, through a **request context**: the `request`
[fixture](../../glossary.md#fixture), or `page.request`, which shares the page's cookies. It is used for API tests and to set up
data quickly for UI tests.

### Why we need it

API tests are much faster than UI tests and check the rules where they live. Using the same tool for
both means one [runner](../../glossary.md#runner), one report and shared fixtures, and lets a UI test create its data through the
API in milliseconds.

### Simple explanation

```ts
test('creates a booking', async ({ request }) => {
  const response = await request.post('https://restful-booker.herokuapp.com/booking', { data: booking });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.booking.firstname).toBe(booking.firstname);
});
```

GraphQL is a `POST` request with a `query` and `variables`. Check that `errors` is missing and that `data` has
exactly the fields you asked for. Validate every body against a schema (with [zod](../../glossary.md#zod) here), so a changed
API fails with the field's name.

### Analogy

Checking a vending machine from the back, with the service key. You test that it gives the right
change and stock without pressing the buttons on the front each time. You still press the front once,
to know customers can use it.

### Diagram

```mermaid
flowchart LR
  T[Spec] --> C[Client class: one method per operation]
  C --> R[APIRequestContext]
  R --> S[Service]
  S --> R
  R --> Z[zod schema: parse the body]
  Z --> T
```

### Real-world example

A shop's UI test needs a customer with three past orders. Creating them through the screens takes a
minute. Three API calls in a fixture take a quarter of a second, and the UI test checks only the order
history page.

### Enterprise and production example

API suites cover each endpoint's success and error cases, authentication, and schemas; UI suites use
the same clients to set up data. Clients are one class per service, with one method per operation,
and never assert: tests do.

### In this repository

- [`packages/api-framework`](../../../../packages/api-framework) tests three public APIs: REST
  (Restful-Booker), GraphQL (a countries API) and [SOAP](../../glossary.md#soap).
- [`booking.client.ts`](../../../../packages/api-framework/src/clients/booking.client.ts) is a thin client
  that "never asserts and never throws on a 4xx: negative tests need those responses".
- [`tests/graphql/countries.spec.ts`](../../../../packages/api-framework/tests/graphql/countries.spec.ts)
  checks that a query returns exactly the requested fields, through a zod schema.
- [Lab 07](../../../../packages/examples/labs/07-api-chaining) fixes a test that hard-codes a record id.
- [API problems](../../../api-problems.md) lists the faults the API suites look for.

### When to use it and when not to

- API tests for business rules, validation, errors and authentication.
- API calls in fixtures to set up data for UI tests.
- Not a replacement for a few UI tests that prove the screens work.
- Not for load testing: that is k6's job (chapter 7 of the learning path).

### Advantages and disadvantages

| Advantages                                    | Disadvantages                              |
| --------------------------------------------- | ------------------------------------------ |
| Fast, stable, close to the rules              | Says nothing about what the user sees      |
| Same runner, fixtures and reports as UI tests | Public demo APIs are slow or down at times |

### Common mistakes

1. Hard-coded ids from someone else's data (lab 07). Create what the test needs.
2. Checking only the status code, not the body.
3. [Assertions](../../glossary.md#assertion) inside the client class, which then cannot be used for negative tests.

### Best practices

- One client per service, one method per operation, no assertions inside.
- Parse every response body with a schema.
- Each test creates its own data and cleans it up.

### Production recommendations

Read base URLs and credentials from configuration, never literals. Never call a public demo API in a
loop or under load. Add contract tests between your own services.

### Told three ways

- **To a junior engineer:** use the `request` fixture to call an API, then check the status and the body.
- **To a senior engineer:** thin typed clients over `APIRequestContext`, schemas on every body, API
  set-up for UI tests, and contracts between services.
- **In an interview:** "I test APIs with Playwright's request context through one client per service,
  validate bodies with zod and keep assertions in specs. Here the API framework covers REST, GraphQL
  and SOAP, and UI tests can set up data through the same clients."

### Questions

- **Interview:** `request` fixture or `page.request`?
  <details><summary>Answer</summary>`page.request` shares the page's cookies, so it acts as the
  signed-in user; the `request` fixture has its own.</details>
- **Coding:** Send a GraphQL query with a variable.
  <details><summary>Answer</summary>`await request.post(url, { data: { query, variables: { code: 'IN' } } })`</details>
- **Scenario:** An API test passes but the UI shows the wrong total. What is missing?
  <details><summary>Answer</summary>A UI check of what the user sees, or a test of how the UI uses
  the response.</details>

## Concept: WebSockets

### What it is

A **WebSocket** is a connection that stays open, so a server can push messages to the page at any
time: chat, live prices, notifications. `page.routeWebSocket(url, handler)` lets a test play the
server: answer what the page sends, and push messages to it.

### Why we need it

Real-time screens depend on messages arriving at the right moment. A real server sends them when it
wants; a test needs them on cue, including the rare ones such as "connection lost".

### Simple explanation

```ts
await page.routeWebSocket('wss://realtime.example.test/ws', (ws) => {
  ws.onMessage((message) => {
    if (message === 'ping') ws.send('pong');
  });
});
await page.goto('/chat');
await expect(page.getByRole('status')).toHaveText('pong');
```

To watch real traffic instead of faking it, listen with `page.on('websocket', …)` and the socket's
`framesent` and `framereceived` events.

### Analogy

A radio drill. Instead of waiting for a real emergency call, the trainer speaks into the radio and
watches how the operator responds.

### Diagram

```mermaid
sequenceDiagram
  participant Page
  participant Fake as routeWebSocket (the test)
  Page->>Fake: connect wss://…/ws
  Page->>Fake: "ping"
  Fake-->>Page: "pong"
  Fake-->>Page: pushed: "price 101.5"
  Note over Page: the test checks what the page shows
```

### Real-world example

A trading screen must turn a price red when it falls. The test pushes two prices, 101 then 99, and
checks the colour, with no market data feed.

### Enterprise and production example

Teams test real-time UIs with a fake socket in component and UI tests, and check the real socket
service with a few end-to-end and load tests. Reconnects and message order get their own cases.

### In this repository

[`tests/features/websocket.spec.ts`](../../../../packages/playwright-framework/tests/features/websocket.spec.ts)
uses `routeWebSocket` to answer messages the page sends. The order service's real socket is
checked under load. The k6 `ws` profile follows 10 orders a second on a WebSocket, with a gate on
connect and decision times ([Performance](../../07-performance.md)).

### When to use it and when not to

- Fake the socket to test how the page shows pushed data and lost connections.
- Use the real socket in a few end-to-end tests of the whole path.

### Advantages and disadvantages

| Advantages                           | Disadvantages                                           |
| ------------------------------------ | ------------------------------------------------------- |
| Messages on cue, including rare ones | A fake may not match the real server's message format   |
| No real-time back end needed         | Timing between messages is still something to get right |

### Common mistakes

1. Routing the socket after the page has connected.
2. Waiting a fixed time for a message instead of asserting on what the page shows.

### Best practices

- Assert on the screen, not on internal message counts.
- Keep the message formats in one place, shared with the server's contract.

### Production recommendations

Test reconnect and back-off behaviour, and keep a real-socket test in the suite that runs against the
deployed service.

### Told three ways

- **To a junior engineer:** `routeWebSocket` lets the test send the page the messages it would get live.
- **To a senior engineer:** fake the socket for UI states, test the real one end to end, and share
  message schemas.
- **In an interview:** "I use routeWebSocket to push messages on cue and check what the page shows,
  and keep real end-to-end checks of the socket. Here the websocket spec fakes the server, and a k6
  profile checks the order service's real socket under load."

### Questions

- **Interview:** How do you watch real WebSocket frames?
  <details><summary>Answer</summary>`page.on('websocket', ws => ws.on('framereceived', …))`.</details>
- **Coding:** Push "connection lost" to the page as soon as it connects.
  <details><summary>Answer</summary>`await page.routeWebSocket(url, (ws) => ws.send('connection lost'));`</details>
- **Scenario:** A chat test is [flaky](../../glossary.md#flaky-test) on message order. What do you check?
  <details><summary>Answer</summary>Whether the test waits for each message to show before sending
  the next.</details>

## Exercises

1. Write three states of a product list page you would reach with `page.route`, and how.
2. Write a client class with `getBooking(id)` and `createBooking(data)`, with no assertions inside.

## Hands-on lab

Do [lab 06](../../../../packages/examples/labs/06-late-route) and [lab 07](../../../../packages/examples/labs/07-api-chaining)
(`pnpm lab 06`, `pnpm lab 07`). Then run `pnpm test:api` and open the report.

## Mini project

On SauceDemo, make the product images fail with `route.abort()` and check what the page shows. Then
write an API test against Restful-Booker that creates, reads and deletes a booking, with a zod schema.

## Quiz

1. When must `page.route` be registered? <details><summary>Answer</summary>Before the page sends the request.</details>
2. Which fixture sends API requests without a browser? <details><summary>Answer</summary>`request`.</details>
3. How do you fake a WebSocket server? <details><summary>Answer</summary>`page.routeWebSocket`.</details>

## Flashcards

| Front            | Back                                                 |
| ---------------- | ---------------------------------------------------- |
| `route.fulfill`  | Answer a request with your own response              |
| `route.abort`    | Fail a request                                       |
| HAR              | A recording of traffic, replayed with `routeFromHAR` |
| Request context  | HTTP requests without a browser                      |
| `routeWebSocket` | Play the server of a WebSocket                       |

## Summary

Intercept requests to reach states the server will not give on demand, and register routes before
navigating. Test APIs with the request context through thin clients and schemas. Fake WebSockets to
push messages on cue, and keep real end-to-end checks too.

## Revision

In a week, write from memory a test that mocks an empty list and checks the "no items" message.

## See also

- [Playwright 4: debugging and reports](04-debugging-and-reports.md).
- Next: [Playwright 6: running at scale](06-at-scale.md).
- [API testing](../../04-api-testing.md); [Contracts](../../08-contracts.md).
