# Fixture architecture

Fixtures are how a spec gets everything it uses: pages, flows, connections, options, checks that
run around every test, and the signed-in user. They replace a dependency-injection container: lazy
(made only when a test asks), scoped (per test or per worker), torn down automatically, and visible in
the trace. The rules below are enforced by the lint where they can be.

## One `test` per package

Each package that has specs exports its own `test` and `expect` from its fixtures, and its specs
import them from there, never `test` straight from `@playwright/test` (lint: `no-restricted-imports`
on the journey, smoke, visual, data and API specs; type imports are fine).

| Package                | Fixtures                | What they give                                                                |
| ---------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| `playwright-framework` | `src/fixtures/index.ts` | pages and flows, the health guard, healing, console and network checks, roles |
| `data-framework`       | `src/fixtures.ts`       | the service, Postgres, MongoDB, Kafka, tokens, seeded products                |
| `api-framework`        | `src/fixtures.ts`       | API clients per demo API                                                      |
| `apps/web` e2e         | `tests/e2e/*.ts`        | signed-in viewer and admin (setup project)                                    |

## Layers, merged

`playwright-framework`'s `test` is `mergeTests(healing, pages, checks, roles)`: four independent sets,
each knowing nothing of the others, combined once. A new concern is a new set, not a bigger file.

## Scope: test or worker

| Scope          | For                                   | Examples                                                       |
| -------------- | ------------------------------------- | -------------------------------------------------------------- |
| test (default) | anything with state a test can change | pages, flows, `signedInPage`, the network log                  |
| worker         | expensive to make, safe to share      | `env`, target health, database pools, Kafka bus, role sessions |

A worker fixture never holds state one test can leave behind for the next: a database pool yes, a
row it created no.

## Option, auto and plain fixtures

- **Option** (`{ option: true }`): a value a spec or project sets with `test.use()`: `targetName`,
  `healMode`, `slowRequestMs`, `role`.
- **Auto** (`{ auto: true }`): runs for every test without being asked: the health guard skips a test
  whose demo site is down; the network log is attached to every failure.
- **Plain**: made only when a test names it.

## Roles: one fixture per kind of user

```ts
test.use({ role: 'problem' });
test('...', async ({ signedInPage }) => { ... });
```

Each worker signs in once per role it is asked for and keeps the session (storage state) in a file
under the project's output folder; every test with that role starts in a fresh context from it. Two
ways to start signed in, for two needs:

- the `auth` setup project saves one standard-user session for the whole run, for specs that just
  need "a signed-in user" (`storageState: SAUCE_AUTH_FILE`);
- the `role` fixture makes any account's session on demand, per worker, for specs about what a kind
  of user sees.

The login itself is tested once, in the login journey.

## Pages, app actions, screenplay

Which pattern a spec uses is decided in [ADR 0018](adr/0018-page-objects-app-actions-screenplay.md).
