# @aiqa/contract-tests

Consumer-driven contracts ([Pact](https://docs.pact.io)) for the order service, from two consumers
that each record only what they rely on:

| Consumer        | Talks to the order service by                | Code                       | Contract                                 |
| --------------- | -------------------------------------------- | -------------------------- | ---------------------------------------- |
| `storefront`    | HTTP: place, read, update a product          | `src/storefront-client.ts` | `pacts/storefront-order-service.json`    |
| `notifications` | Kafka: `orders.confirmed`, `orders.rejected` | `src/notifications.ts`     | `pacts/notifications-order-service.json` |

```bash
npx pnpm test:contract:consumer   # consumer tests: write the pacts (no stack needed)
npx pnpm stack:up                 # the order service and its stack
npx pnpm test:contract            # consumer tests, the bi-directional check, then the provider check
npx pnpm contract:openapi breaking --base main   # breaking changes to the API since main
```

## How it works

1. **Consumer tests** (`tests/consumer`) run the real client code against Pact's mock server. Each
   interaction says what the consumer sends and the least it needs back: `uuid()`, `integer()`,
   `equal('confirmed')`. Pact writes them to `pacts/` (V4 format).
2. **Provider check** (`tests/provider`) replays the storefront's interactions against the running
   service. Before each one, a _state handler_ creates what the interaction assumes ("an order is
   confirmed": put the product in stock, place the order, wait until it is confirmed).
3. **Messages** have nothing to replay over HTTP, so Pact asks for each event by its description and
   gets it from `confirmedEvent()` and `rejectedEvent()` in `apps/order-service/src/events.ts`: the
   same functions the service publishes with. The topic travels as message metadata and is checked too.

4. **Bi-directional** (`tests/bidirectional`) compares each pact with the service's published
   documents without running it: the storefront's requests and expected responses with the OpenAPI
   document, the notifications events with the AsyncAPI document (`apps/order-service/src/asyncapi.ts`).
   A request the consumer expects to succeed must satisfy the schema in full; an expected response may
   list fewer fields than documented, but none the document does not promise.
5. **Mock from the document** (`tests/mock`): the storefront client against Prism serving the OpenAPI
   document, which is all a consumer team has before the service exists. Prism refuses a request the
   document does not allow (422) or one without the token it asks for (401). CI starts Prism; the
   commands to run it yourself are at the top of the test.

## Breaking changes on a pull request

`src/openapi-diff.ts` compares the API document built from the base branch with the one built from the
pull request. A request may accept more, never less; a response may promise less variety, never more.
So a new required request field, a removed response field, a response that may now be null, a new enum
value in a response or a route that now needs a token all fail CI's contracts job. When a break is
agreed, serve it under a new version (/v2), or label the pull request `breaking-change` and re-run the job.

## Why both this and the OpenAPI checks

The data suite checks every response against the service's OpenAPI document (`GET /openapi.json`):
that is the provider's promise to everyone. Pact checks what each consumer actually uses: a field the
storefront reads cannot be renamed, but one nobody reads can. The two together catch a breaking change
before it ships, from both directions.

## Notes

- `PACT_DO_NOT_TRACK=true` is set in `vitest.config.ts`: Pact's core otherwise reports anonymous usage.
  `@scarf/scarf`'s install script is ignored in `pnpm-workspace.yaml` for the same reason.
- CI's contracts job runs the stack's Pact Broker (`COMPOSE_PROFILES=contracts`): the consumers publish
  there, the provider verifies the latest from it, and can-i-deploy asks it before each recorded deploy.
- `pacts/` is regenerated on every consumer run and is not committed.
