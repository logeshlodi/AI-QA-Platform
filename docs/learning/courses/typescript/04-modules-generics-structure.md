# TypeScript for QA 4: modules, generics and project structure

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Async code and errors](03-async-and-errors.md)
- **Learning objectives:** by the end you can
  - organise code in modules with named exports, and share it between packages of a monorepo;
  - write a generic function and read the generics in [Playwright](../../glossary.md#playwright)'s [fixtures](../../glossary.md#fixture);
  - use utility types (`Partial`, `Pick`, `Omit`, `Record`, `Exclude`) to build types from types.

## Concept: modules, exports and a monorepo

### What it is

A **module** is one file with its own scope: nothing in it is visible outside unless it is exported.
`export` shares a name; `import` uses it. A **monorepo** keeps several packages in one [repository](../../glossary.md#repository); a
workspace tool (pnpm here) links them, so one package imports another by its name.

### Why we need it

A [test framework](../../glossary.md#test-framework) grows to hundreds of files. Modules keep each one small and say exactly what it
offers. Packages let the [API](../../glossary.md#api) framework, the web framework and the shared tools change and be tested
separately while living together.

### Simple explanation

```ts
// packages/shared/src/errors.ts: named exports.
export class AppError extends Error {}
export class ConfigError extends AppError {}

// packages/shared/src/index.ts: one front door for the package.
export * from './errors';
export * from './env';

// Another package imports by the package's name, not by a file path.
import { ConfigError } from '@aiqa/shared';

// Type-only imports disappear from the compiled JavaScript.
import type { Page } from '@playwright/test';
```

The other package lists it in its `package.json` as `"@aiqa/shared": "workspace:*"`, and pnpm links the
folder in.

### Analogy

A module is a shop with a front counter. You buy what is on the counter (the exports); the stock room
(everything else) is not for customers. A monorepo is a shopping centre: separate shops, one building.

### Diagram

```mermaid
flowchart TB
  subgraph monorepo [One repository, pnpm workspace]
    S["@aiqa/shared: errors, env, logger"]
    PF["@aiqa/playwright-framework: pages, fixtures, specs"]
    API["@aiqa/api-framework: clients, schemas"]
    SH["@aiqa/self-healing-engine"]
  end
  PF --> S
  API --> S
  PF --> SH
```

### Real-world example

Three test repositories each had their own copy of the "read the environment" helper. A new variable
was added to one and forgotten in the others. One shared package, imported by all three, made it one
change.

### Enterprise and production example

Teams use one package per concern (API clients, [UI](../../glossary.md#ui) framework, test data, reporting) and a shared
package for config, errors and logging. Each package exports through one `index.ts`, and lint stops
deep imports into another package's internals.

### In this repository

- `pnpm-workspace.yaml` lists `packages/*` and `apps/*`; packages depend on each other with
  `workspace:*`, as `@aiqa/playwright-framework` does on `@aiqa/expect` and `@aiqa/reporting-engine`.
- `packages/shared/package.json` points `main` and `types` at `./src/index.ts`, its front door.
- AGENTS.md forbids default exports in packages; named exports keep names the same everywhere.
- `docs/architecture.md` shows which package depends on which.

### When to use it and when not to

- Named exports, one front door per package.
- A new package for a concern several others share, or that has its own tests and release.
- Not a package per file; a folder inside a package is often enough.

### Advantages and disadvantages

| Advantages                                       | Disadvantages                                       |
| ------------------------------------------------ | --------------------------------------------------- |
| Clear boundaries; each package tested on its own | More configuration: workspaces, tsconfig, build     |
| Shared code changes once, for every package      | A change to a shared package can affect all of them |

### Common mistakes

1. Default exports, renamed differently in every importing file.
2. Importing another package's internal file by path instead of its front door.
3. Circular imports between two modules that each need the other.

### Best practices

- `import type` for types only.
- Keep the dependency direction one way: shared code never imports a framework package.

### Production recommendations

Generate a dependency graph in [CI](../../glossary.md#ci) and fail on cycles. Run only the tests of packages a change affects;
the workspace graph says which they are.

### Told three ways

- **To a junior engineer:** export what others need; import it by the package's name.
- **To a senior engineer:** a pnpm workspace of focused packages with named exports, one front door
  each, no cycles, affected-only test runs.
- **In an interview:** "It's a pnpm monorepo: packages per concern, linked with workspace:*. Each
  package exports through src/index.ts with named exports only. Shared holds config, errors and the
  logger, and nothing shared imports a framework package."

### Questions

- **Interview:** Why are default exports forbidden in packages here?
  <details><summary>Answer</summary>Each importer could name a default export differently; named exports keep one name.</details>
- **Coding:** Import only the `Page` type from Playwright.
  <details><summary>Answer</summary>`import type { Page } from '@playwright/test';`</details>
- **Scenario:** Two packages import each other and the build fails. What do you do?
  <details><summary>Answer</summary>Move the shared part to a third package both can import.</details>

## Concept: generics

### What it is

A **generic** is a type parameter: a placeholder for a type, filled in when the code is used. `Array<T>`
is a list of some `T`. A generic function, `function first<T>(items: T[]): T`, works for any `T` and
keeps it exact. A **constraint**, `<T extends string>`, limits what `T` may be.

### Why we need it

Test helpers often work the same way for many types: retry anything, parse with any schema, pick a
random item from any list. Without generics they return `any` and lose the type; with generics the
caller gets the exact type back.

### Simple explanation

```ts
// T is filled in from the argument: first(['a', 'b']) returns string.
function first<T>(items: readonly T[]): T | undefined {
  return items[0];
}

// A constraint: only keys of the handoff contracts are allowed, and the return type follows the key.
function checkHandoff<H extends Handoff>(name: H, value: unknown): z.infer<(typeof CONTRACTS)[H]> {
  return CONTRACTS[name].parse(value);
}
const plan = checkHandoff('plan-spec', input); // typed as that hand-off's shape

// Playwright's fixtures are generic: you pass the types of the fixtures you add.
const test = base.extend<{ inventory: InventoryPage }>({
  inventory: async ({ page }, use) => use(new InventoryPage(page)),
});
```

### Analogy

A generic is a labelled storage box: "box of T". Put screws in and it is a box of screws; the label
travels with it, so nobody reaches in expecting nails.

### Diagram

```mermaid
flowchart LR
  A["checkHandoff('plan-spec', value)"] --> H["H = 'plan-spec'"]
  H --> C["CONTRACTS[H]: that hand-off's schema"]
  C --> R["return type: z.infer of that schema"]
```

### Real-world example

A `retry(fn)` helper returned `Promise<any>`. A caller treated a booking as an order, and the error
showed up in a later test. `retry<T>(fn: () => Promise<T>): Promise<T>` kept the type, and the mistake
became a compile error.

### Enterprise and production example

Frameworks use generics for clients (`get<T>(path, schema)`), fixtures, builders of test data and result
types. The rule of thumb is that a generic must connect two places, an input and an output; one used
once is noise.

### In this repository

- `packages/ai-agents/src/handoffs.ts`: `checkHandoff<H extends Handoff>` returns the shape of the
  hand-off named, checked with that hand-off's [zod](../../glossary.md#zod) schema.
- `packages/ai-agents/src/eval.ts`: `formatEval<L extends string>`, and
  `orchestrate/steps.ts`: `stepOutput<S extends OrchestrationStep>`.
- `packages/playwright-framework/src/fixtures/index.ts`: `base.extend<PageFixtures>(…)` and friends,
  combined with `mergeTests` into the one `test` specs import.

### When to use it and when not to

- A generic when the output type depends on the input type.
- A constraint (`extends`) to say what the code needs from `T`.
- Not a generic that appears once; write the concrete type.

### Advantages and disadvantages

| Advantages                                      | Disadvantages                                      |
| ----------------------------------------------- | -------------------------------------------------- |
| Reusable helpers that keep exact types          | Error messages from deep generics are hard to read |
| Library types (fixtures, schemas) fit your code | Clever generics make code hard for beginners       |

### Common mistakes

1. `<T>` with no link between input and output.
2. `as T` inside a generic to silence an error: it hides real mistakes.
3. Forgetting a constraint, then accessing a property `T` might not have.

### Best practices

- Name type parameters for what they are when it helps (`H extends Handoff`, not just `T`).
- Prefer inference: callers should rarely write `<…>` themselves.

### Production recommendations

Keep generic code in small, well-tested library functions, and keep specs free of it. A spec should read
like the user's journey, not like type algebra.

### Told three ways

- **To a junior engineer:** a generic is a type placeholder; the caller's value fills it in.
- **To a senior engineer:** generics link input and output types, constraints state requirements,
  inference keeps call sites clean.
- **In an interview:** "checkHandoff here is generic over the hand-off name, so it parses with that
  hand-off's schema and returns exactly its type. Playwright's base.extend is generic over the fixtures
  we add, which is how every spec gets typed [page objects](../../glossary.md#page-object)."

### Questions

- **Interview:** What does `<T extends string>` mean?
  <details><summary>Answer</summary>`T` can be any string type, such as a union of literals, but nothing else.</details>
- **Coding:** Write `pick<T>(items: readonly T[], random: () => number): T`.
  <details><summary>Answer</summary>`const pick = <T,>(items: readonly T[], random: () => number): T => items[Math.floor(random() * items.length)]!;`</details>
- **Scenario:** A helper returns `Promise<any>` and a caller misuses the result. Fix the helper.
  <details><summary>Answer</summary>Make it generic so the result type follows the input: `Promise<T>`.</details>

## Concept: utility types and building types from types

### What it is

**Utility types** make a new type from an existing one. `Partial<T>` makes every property optional;
`Required<T>` the opposite. `Pick<T, 'a' | 'b'>` keeps some properties; `Omit<T, 'a'>` drops some.
`Record<K, V>` is an object with keys `K` and values `V`. `Exclude<U, X>` removes members from a union.
`keyof` and `typeof` turn values and objects into types.

### Why we need it

Test code needs many variations of one shape: a booking to create (no id yet), a change to a booking
(any fields), a filter (some fields). Writing each by hand means they drift apart from the real shape;
deriving them keeps them in step.

### Simple explanation

```ts
interface Booking {
  id: number;
  firstname: string;
  lastname: string;
  totalprice: number;
}

type NewBooking = Omit<Booking, 'id'>; // the server sets the id
type BookingChanges = Partial<Booking>; // a patch may change any field
type BookingFilter = Partial<Pick<Booking, 'firstname' | 'lastname'>>; // search by name, both optional
type Headers = Record<string, string>;

const sauceUsers = { standard: 'standard_user', lockedOut: 'locked_out_user' } as const;
type SauceUser = keyof typeof sauceUsers; // 'standard' | 'lockedOut'
type SignedInRole = Exclude<SauceUser, 'lockedOut'>; // a locked-out user cannot sign in
```

### Analogy

Utility types are photocopier settings: the same original, copied with some boxes hidden (`Omit`), only
some boxes (`Pick`) or every box marked "optional" (`Partial`). Change the original and every copy
follows.

### Diagram

```mermaid
flowchart LR
  B["Booking: id, firstname, lastname, totalprice"] --> O["Omit id: NewBooking"]
  B --> P["Partial: BookingChanges"]
  B --> PP["Partial of Pick names: BookingFilter"]
  U["SauceUser: standard, lockedOut, …"] --> E["Exclude lockedOut: SignedInRole"]
```

### Real-world example

A team wrote a separate `BookingInput` type by hand. The API renamed `totalprice` to `totalPrice`; the
main type was updated and the input type was not, so test data was silently wrong. `Omit<Booking, 'id'>`
would have changed with it.

### Enterprise and production example

Teams derive types from one source: from a zod schema (`z.infer`), from OpenAPI, or from one [interface](../../glossary.md#interface)
with utility types. Only the source is edited by hand, and the [compiler](../../glossary.md#compiler) updates everything that depends
on it.

### In this repository

- `packages/api-framework/src/clients/booking.client.ts`: `list(filter: Partial<Pick<Booking, 'firstname' | 'lastname'>>)`,
  `patch(id, changes: Partial<Booking>)` and `Record<string, string>` for headers.
- `packages/playwright-framework/src/data/users.ts`: `type SauceUser = keyof typeof sauceUsers`; the
  fixtures then use `Exclude<SauceUser, 'lockedOut'>` for roles that can sign in.
- `packages/ai-agents/src/handoffs.ts`: `type Handoff = keyof typeof HANDOFF_CONTRACTS`, with
  `satisfies Record<string, z.ZodType>` checking every contract is a schema without widening the type.

### When to use it and when not to

- Derive variations from one source type with utility types.
- `keyof typeof` to turn a fixed object into a union of its keys.
- Not long chains of utility types in one line; name the steps.

### Advantages and disadvantages

| Advantages                              | Disadvantages                                           |
| --------------------------------------- | ------------------------------------------------------- |
| Variations stay in step with the source | Nested utility types are hard to read at a glance       |
| Less hand-written type code             | Hovering in the editor is needed to see the final shape |

### Common mistakes

1. Writing input and update types by hand next to the main type.
2. `Partial<T>` where only some fields are really optional.
3. `Record<string, T>` where a fixed set of keys is known (use a union of keys).

### Best practices

- One source of truth per shape: a schema or an interface.
- Give derived types names (`NewBooking`), so error messages are readable.

### Production recommendations

When the API has a published contract (OpenAPI or a schema), generate or infer the base types from it,
and derive the rest with utility types. Contract tests then check the source.

### Told three ways

- **To a junior engineer:** build new types from old ones; change the original and they all follow.
- **To a senior engineer:** one source shape, `Omit`/`Pick`/`Partial` variations, `keyof typeof` for
  fixed objects, `satisfies` to check without widening.
- **In an interview:** "The booking client takes a filter typed Partial of Pick of Booking, and a patch
  typed Partial of Booking, so both follow the main type. Signed-in roles are Exclude of SauceUser and
  lockedOut, so a test can't ask to sign in as a user who never can."

### Questions

- **Interview:** `Pick` versus `Omit`?
  <details><summary>Answer</summary>`Pick` keeps the named properties; `Omit` keeps all but the named ones.</details>
- **Coding:** Make a type for a booking without `id` and with every other field optional.
  <details><summary>Answer</summary>`type Draft = Partial<Omit<Booking, 'id'>>;`</details>
- **Scenario:** A hand-written input type drifted from the API type. How do you stop it happening again?
  <details><summary>Answer</summary>Derive it: `Omit<Booking, 'id'>`, or infer both from one schema.</details>

## Exercises

1. Write `NewOrder`, `OrderChanges` and `OrderFilter` from one `Order` interface.
2. Find one generic function in `packages/ai-agents/src` and explain what links its input and output.

## Hands-on lab

Run `pnpm --filter @aiqa/playwright-framework exec tsc --noEmit --listFiles | grep shared` to see which
files of the shared package the framework compiles.

## Mini project

Write a generic `buildList<T>(build: (i: number) => T, count: number): T[]` test-data helper, use it
with a `NewBooking` builder, and [unit test](../../glossary.md#unit-test) it.

## Quiz

1. What is a module's scope? <details><summary>Answer</summary>Its own: only exports are visible outside.</details>
2. What links a generic's input and output? <details><summary>Answer</summary>The type parameter used in both.</details>
3. What does `keyof typeof sauceUsers` give? <details><summary>Answer</summary>The union of that object's keys.</details>

## Flashcards

| Front         | Back                                           |
| ------------- | ---------------------------------------------- |
| `workspace:*` | Depend on another package in the same monorepo |
| Generic `<T>` | A type placeholder the caller fills in         |
| `Partial<T>`  | Every property optional                        |
| `Omit<T, K>`  | All properties except `K`                      |
| `satisfies`   | Check a value's type without widening it       |

## Summary

Modules export what others need, through one front door per package, and the pnpm workspace links the
packages. Generics keep exact types through reusable helpers and fixtures. Utility types build every
variation of a shape from one source, so they never drift apart.

## Revision

In a week, write `Omit`, `Pick` and `Partial` variations of a type from memory, and one generic helper.

## See also

- [The course index](README.md).
- [Architecture, MCP and healing in the Playwright course](../playwright/08-architecture-mcp-healing.md).
- `docs/architecture.md`, for how the packages fit together.
