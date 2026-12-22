# TypeScript for QA 1: types in depth

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Beginner to intermediate
- **Prerequisites:** [TypeScript from zero](../../level-0/09-typescript-from-zero.md)
- **Learning objectives:** by the end you can
  - use literal and union types, and let [TypeScript](../../glossary.md#typescript) infer the rest;
  - choose between an [interface](../../glossary.md#interface) and a type alias, and between an `enum` and an `as const` union;
  - narrow `unknown` data safely with type guards and [zod](../../glossary.md#zod).

This is the first chapter of the TypeScript for [QA](../../glossary.md#qa) course. Its examples come from this [repository](../../glossary.md#repository)'s
test code, so each idea is shown where it is used.

## Concept: literal types, unions and inference

### What it is

A **literal type** is one exact value as a type: `'standard'`, `404`, `true`. A **union** combines types
with `|`: `'off' | 'suggest' | 'runtime'` means "one of these three strings". **Inference** is
TypeScript working out a type from the value, so you do not have to write it.

### Why we need it

Tests pass many fixed choices around: a user role, a browser, a heal mode, a status code. A plain
`string` accepts typos such as `'runtme'`; a union refuses them before the test runs.

### Simple explanation

```ts
type HealMode = 'off' | 'suggest' | 'runtime';
let mode: HealMode = 'suggest';
mode = 'runtme'; // error: Type '"runtme"' is not assignable to type 'HealMode'.

const products = 6; // inferred: the literal type 6, because a const cannot change
let count = 6; // inferred: number, because a let can

// as const keeps the literal types of every element, so a union can be made from a list.
const BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
type Browser = (typeof BROWSERS)[number]; // 'chromium' | 'firefox' | 'webkit'
```

### Analogy

A drop-down menu instead of a free text box. The person can only pick a valid option, and you never
have to clean up "Chromiun" in the data later.

### Diagram

```mermaid
flowchart LR
  L["as const list: ['chromium', 'firefox', 'webkit']"] --> U["union type: 'chromium' | 'firefox' | 'webkit'"]
  U --> V{A value}
  V -- one of them --> OK[Compiles]
  V -- a typo --> ERR[Error before the test runs]
```

### Real-world example

A test helper took the environment name as a string. Someone passed `'stagging'`, the helper fell back
to [production](../../glossary.md#production), and tests ran against the live site. A union type `'dev' | 'staging' | 'prod'` would have
stopped it at compile time.

### Enterprise and production example

Teams derive unions from one list of values (`as const`), so the list and the type cannot disagree.
The same list then drives validation (a zod `z.enum`) and the command-line options.

### In this repository

- `packages/interview-learning/src/types.ts`: `TOPICS = [...] as const` and
  `type Topic = (typeof TOPICS)[number]`; the quiz's `--topic` option takes its choices from the same list.
- `packages/shared/src/env.ts`: `HEAL_MODE: z.enum(['off', 'suggest', 'runtime'])` and
  `type HealMode = Env['HEAL_MODE']`, so the setting is checked at start-up and typed in the code.
- `packages/playwright-framework/src/fixtures/index.ts`: `type SignedInRole = Exclude<SauceUser, 'lockedOut'>`
  builds a union from another (more in chapter 4).

### When to use it and when not to

- Use a union for every fixed set of choices.
- Let TypeScript infer local variables; write types on function parameters and exported values.
- Do not use a union for open-ended data such as user names.

### Advantages and disadvantages

| Advantages                                     | Disadvantages                                                     |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| Typos caught before running; editor completion | A union in many places is work to change; derive it from one list |
| One list can drive the type and the validation | `as const` and `(typeof X)[number]` look odd at first             |

### Common mistakes

1. `string` for a fixed set of choices.
2. Writing the same union by hand in three files, so they drift apart.
3. Forgetting `as const`, so the list is just `string[]`.

### Best practices

- One source list with `as const`, one derived type, one derived schema.
- Name unions for the domain (`HealMode`, `Topic`), not for the type (`StringOptions`).

### Production recommendations

Keep shared unions in a shared package, export them, and check external values against the same list
at the boundary (zod), so configuration and code agree.

### Told three ways

- **To a junior engineer:** a union says "one of these values"; TypeScript refuses anything else.
- **To a senior engineer:** derive unions from `as const` lists and pair them with schemas; let inference
  handle locals.
- **In an interview:** "I model fixed choices as literal unions derived from an as-const list, and
  validate the same list at the boundary. Here the quiz topics are an as-const list whose type and [CLI](../../glossary.md#cli)
  choices come from it, and HEAL_MODE is a zod enum with the type taken from the schema."

### Questions

- **Interview:** What does `as const` do to an array?
  <details><summary>Answer</summary>Makes it readonly and keeps each element's literal type, so a union
  can be derived from it.</details>
- **Coding:** Make a type `Status` from `const STATUSES = ['passed', 'failed', 'flaky'] as const`.
  <details><summary>Answer</summary>`type Status = (typeof STATUSES)[number];`</details>
- **Scenario:** A test helper accepts any string for the browser and silently uses Chromium for typos.
  Fix it.
  <details><summary>Answer</summary>Type the parameter as a `Browser` union, and validate values from
  outside with a schema.</details>

## Concept: interfaces, type aliases and enums

### What it is

An **interface** names the shape of an object. A **type alias** (`type X = …`) names any type: an
object shape, a union, a function. An **enum** is TypeScript's own list of named constants
(`enum Status { Passed, Failed }`), which, unlike other types, also exists as an object at run time.

### Why we need it

Tests pass users, products, [API](../../glossary.md#api) responses and options around. Named shapes make every function's
inputs and outputs clear, and the [compiler](../../glossary.md#compiler) checks every use.

### Simple explanation

```ts
interface User {
  readonly username: string; // cannot be changed after creation
  password: string;
  lockedOut?: boolean; // may be missing
}

type Outcome = 'products' | 'error'; // a union: only a type alias can name this
type Login = { user: User; outcome: Outcome }; // an object: either works

// An enum, and the union that usually replaces it:
enum Browser {
  Chromium = 'chromium',
  Firefox = 'firefox',
}
const BROWSERS = ['chromium', 'firefox'] as const;
type BrowserName = (typeof BROWSERS)[number];
```

Rule of thumb: an interface for object shapes others may extend, a type alias for everything else.

### Analogy

An interface is a form with labelled boxes: name, password, "locked out" (optional). A type alias is a
label you can stick on anything: the form, a choice of answers, a whole process.

### Diagram

```mermaid
flowchart TB
  N{What are you naming?}
  N -- an object shape --> I[interface, or type]
  N -- a union, a tuple, a function --> T[type alias]
  N -- fixed named values --> E{Need a run-time object?}
  E -- no --> U[as const list + union]
  E -- yes --> EN[enum]
```

### Real-world example

A team used numeric enums for statuses (`Status.Failed = 1`). A report then showed "1" instead of
"failed", and a new status inserted in the middle renumbered the rest. String unions avoided both.

### Enterprise and production example

Many teams prefer string unions and `as const` objects to enums: they are plain [JavaScript](../../glossary.md#javascript), compile to
nothing, and work with [JSON](../../glossary.md#json). Interfaces describe internal shapes; shapes from outside come from
schemas (next concept).

### In this repository

- There are no `enum`s: fixed sets are `as const` lists or zod enums, as above.
- Interfaces describe internal shapes, such as `Question` in `packages/interview-learning/src/types.ts`
  and `HealingEngineOptions` in `packages/self-healing-engine/src/engine.ts`.
- `readonly` marks [locators](../../glossary.md#locator) in [page objects](../../glossary.md#page-object) (`readonly username: Locator`), so a test cannot replace them.

### When to use it and when not to

- Interfaces for object shapes inside your code.
- Type aliases for unions, function types and combinations.
- `as const` unions instead of enums, unless a library expects an enum.

### Advantages and disadvantages

| Advantages                                      | Disadvantages                                       |
| ----------------------------------------------- | --------------------------------------------------- |
| Named shapes document every function's contract | Two ways (interface and type) to say similar things |
| Unions and `as const` compile to plain data     | Enums add run-time code and surprises with numbers  |

### Common mistakes

1. Numeric enums whose numbers leak into reports and JSON.
2. An interface for data from an API, trusted without checking.
3. Optional properties everywhere, so the type says nothing.

### Best practices

- Mark what must not change `readonly`.
- Make a property optional only when "missing" is a real, handled case.

### Production recommendations

Agree team rules (interface for objects, unions over enums) in the lint configuration and coding
standards, so code reads the same across packages.

### Told three ways

- **To a junior engineer:** an interface describes an object; `type` can also name a union.
- **To a senior engineer:** interfaces for extendable object shapes, aliases for unions and
  compositions, `as const` unions over enums, `readonly` by default for what should not change.
- **In an interview:** "I use interfaces for object shapes and type aliases for unions, and prefer
  as-const unions to enums because they compile to plain data. This repository has no enums at all; its
  fixed sets are as-const lists or zod enums."

### Questions

- **Interview:** Interface or type alias?
  <details><summary>Answer</summary>Either for objects; an interface can be extended and merged, a type
  alias can also name unions and functions.</details>
- **Coding:** Write an interface `Product` with a read-only `sku`, a `name`, and an optional `discount`.
  <details><summary>Answer</summary>`interface Product { readonly sku: string; name: string; discount?: number }`</details>
- **Scenario:** A report shows status "2" instead of "[flaky](../../glossary.md#flaky-test)". What happened?
  <details><summary>Answer</summary>A numeric enum's value was written out; use a string union.</details>

## Concept: narrowing, type guards and unknown

### What it is

**Narrowing** is TypeScript learning a more exact type inside a check: after `if (typeof x === 'string')`,
`x` is a string. A **type guard** is a function that does such a check and tells the compiler,
written `(value): value is T`. **`unknown`** is the safe type for data you have not checked yet: you
must narrow it before using it.

### Why we need it

Test code handles data that may be several things: an API body, an error, a value from a file. Using
it as if it were checked causes "cannot read properties of undefined" far from the cause.

### Simple explanation

```ts
function describe(value: string | number): string {
  if (typeof value === 'string') return value.toUpperCase(); // here: string
  return value.toFixed(2); // here: number
}

// A type guard: tells TypeScript what filter keeps.
const roles = values.filter((r): r is string => typeof r === 'string');

// unknown forces a check; zod does the check and gives the type.
const body: unknown = await response.json();
const booking = bookingSchema.parse(body); // throws with the field's name if it does not match
```

`any` turns checking off; `unknown` keeps it on. Prefer `unknown` plus a check.

### Analogy

A parcel with no label is `unknown`: you open it and look before you use what is inside. Calling it
`any` is plugging in an unknown device without reading the voltage.

### Diagram

```mermaid
flowchart LR
  U[unknown: an API body] --> G{Check}
  G -- typeof / instanceof / in --> N[Narrowed type]
  G -- type guard: value is T --> N
  G -- zod parse --> N
  G -- fails --> E["Clear error: which field"]
```

### Real-world example

A helper did `const id = (await res.json()).booking.id`. When the API returned an error body, the test
failed with "Cannot read properties of undefined (reading 'id')". Parsing with a schema made it fail with
"booking: Required", at the right place.

### Enterprise and production example

Teams ban `any` without a reason in lint, type every external value as `unknown`, and parse it at the
boundary. Errors in `catch` are `unknown` too, and are narrowed with `instanceof` before use.

### In this repository

- `packages/ai-agents/src/memory.ts` filters with type guards:
  `filter((d): d is TriageDecision => d.kind === 'triage')`.
- `packages/ai-agents/src/guardrails/refusal.ts`:
  `isRefusal = (error: unknown): error is AgentRefusal => error instanceof AgentRefusal`.
- `AGENTS.md`: "prefer `unknown` plus a zod parse over `any`", and `any` needs a comment saying why.

### When to use it and when not to

- `unknown` for anything from outside: [HTTP](../../glossary.md#http), files, `JSON.parse`, `catch`.
- A type guard when the same check is needed in several places.
- Not `as Booking` to silence the compiler: that is a [promise](../../glossary.md#promise), not a check.

### Advantages and disadvantages

| Advantages                                           | Disadvantages                           |
| ---------------------------------------------------- | --------------------------------------- |
| Bad data fails where it enters, with a clear message | More code than trusting the data        |
| The compiler knows the exact type after the check    | A wrong type guard lies to the compiler |

### Common mistakes

1. `as SomeType` on a response body.
2. A type guard that checks one field but claims the whole shape.
3. `catch (e) { e.message }` without checking `e instanceof Error`.

### Best practices

- Parse with a schema at the boundary; use guards inside.
- Keep guards small and tested.

### Production recommendations

Turn on [strict mode](../../glossary.md#strict-mode) and the lint rules against `any`; review every `as` cast. This repository's
strict `tsconfig.base.json` and eslint rules do both.

### Told three ways

- **To a junior engineer:** treat outside data as `unknown` and check it before using it.
- **To a senior engineer:** narrow with typeof, instanceof, `in` and type guards; parse boundaries with
  zod; casts need a reason.
- **In an interview:** "Outside data is unknown until parsed; inside I narrow with guards. Here memory
  filters use `d is TriageDecision` guards, refusals are recognised with an instanceof guard, and
  AGENTS.md asks for unknown plus zod instead of any."

### Questions

- **Interview:** `any` versus `unknown`?
  <details><summary>Answer</summary>`any` turns checking off; `unknown` requires a check before use.</details>
- **Coding:** Write a guard `isError(e: unknown): e is Error`.
  <details><summary>Answer</summary>`const isError = (e: unknown): e is Error => e instanceof Error;`</details>
- **Scenario:** A test fails with "cannot read properties of undefined" three calls away from the API.
  What would have helped?
  <details><summary>Answer</summary>Parsing the response at the client with a schema.</details>

## Exercises

1. Turn three `string` parameters in a helper you know into literal unions.
2. Rewrite an `enum` as an `as const` list plus a union.

## Hands-on lab

In `packages/interview-learning/src/types.ts`, add `'typescript'` to `TOPICS` in a branch, run
`pnpm typecheck`, and see which other files must change. Then undo it.

## Mini project

Write a zod schema for one Restful-Booker booking, take its type with `z.infer`, and write a type guard
for "a booking with a deposit paid".

## Quiz

1. What is a union type? <details><summary>Answer</summary>"One of these types", written with `|`.</details>
2. Why prefer `as const` unions to enums here? <details><summary>Answer</summary>They are plain data and compile to nothing.</details>
3. What type should an API body have before it is parsed? <details><summary>Answer</summary>`unknown`.</details>

## Flashcards

| Front        | Back                                       |
| ------------ | ------------------------------------------ |
| Literal type | One exact value as a type                  |
| `as const`   | Keep literal types; make it readonly       |
| Type alias   | A name for any type                        |
| Type guard   | `(v): v is T`, a check the compiler trusts |
| `unknown`    | Safe "not checked yet"                     |

## Summary

Model fixed choices as unions from one `as const` list. Use interfaces for object shapes and type
aliases for unions; prefer unions to enums. Treat outside data as `unknown`, parse it at the boundary,
and narrow with guards inside.

## Revision

In a week, write from memory a union from an `as const` list and a type guard.

## See also

- Next in the course: TypeScript for QA 2, functions, objects and classes.
- [TypeScript from zero](../../level-0/09-typescript-from-zero.md).
