# TypeScript from zero

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Beginner
- **Prerequisites:** [JavaScript from zero](08-javascript-from-zero.md)
- **Learning objectives:** by the end you can
  - add types to variables and functions, and read the error when they do not match;
  - describe the shape of an object with an [interface](../glossary.md#interface);
  - explain why this [repository](../glossary.md#repository) also checks data from outside with [zod](../glossary.md#zod).

## Concept: types

### What it is

**[TypeScript](../glossary.md#typescript)** is [JavaScript](../glossary.md#javascript) with **types**: labels that say what kind of value a variable or
parameter holds (`string`, `number`, `boolean`, a list of strings …). A program called the
**[compiler](../glossary.md#compiler)** (`tsc`) checks the types before the code runs, then the code runs as plain JavaScript.

### Why we need it

In JavaScript, passing a number where text was expected is found only when that line runs, maybe in
[CI](../glossary.md#ci) at night. TypeScript finds it as you type, and the editor can suggest names because it knows
what each value is.

### Simple explanation

```ts
const user: string = 'standard_user';
const products: number = 6;

function price(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

price(2999); // fine: '$29.99'
price('2999'); // error: Argument of type 'string' is not assignable to parameter of type 'number'.

// A union type: only these values are allowed.
type Role = 'standard' | 'lockedOut' | 'problem';
const who: Role = 'admin'; // error: '"admin"' is not assignable to type 'Role'.
```

Files end in `.ts`. Often you need not write the type: `const products = 6` is already a `number`
(TypeScript **infers** it). Write types on function parameters and return values.

### Analogy

Labelled sockets: a plug for one shape will not go into another. You find out at the wall, not when
the appliance catches fire.

### Diagram

```mermaid
flowchart LR
  S[login.page.ts] --> C{tsc: do the types match?}
  C -- no --> E["error, with file and line"]
  C -- yes --> J[JavaScript] --> R[Playwright runs it]
```

### Real-world example

A checkout function expects a price in cents (a whole number). A new developer passes `"29.99"`, a
string. In TypeScript the editor underlines it at once; in JavaScript a customer might see "$NaN".

### Enterprise and production example

Large teams turn on **[strict mode](../glossary.md#strict-mode)**, the set of checks that refuse vague code (such as a value that
might be missing). The type-check runs in CI on every [pull request](../glossary.md#pr), so type errors never reach `main`.

### In this repository

TypeScript runs in strict mode (`tsconfig.json`), and `pnpm typecheck` is a required check on every
pull request. In [`login.page.ts`](../../../packages/playwright-framework/src/pages/saucedemo/login.page.ts),
`readonly username: Locator` says the field is a [Playwright](../glossary.md#playwright) `Locator`, and
`async login(username: string, password: string = SAUCE_PASSWORD): Promise<void>` says the function
takes two strings (the second has a default) and returns a [promise](../glossary.md#promise) of nothing.

### When to use it and when not to

- Use TypeScript for any test suite more than one person maintains.
- Do not fight the compiler with `any` (which turns checking off); the repository rules ask for a
  comment saying why whenever `any` is used.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                          |
| --------------------------------------------- | ------------------------------------------------------ |
| Mistakes found while typing, not when running | Types to learn; error messages can be long             |
| The editor suggests names and catches typos   | Types are checked at build time only, not on live data |

### Common mistakes

1. Using `any` to make an error go away. Read the error: it is usually right.
2. Believing types check data at run time. A type says what you expect; data from a server can still
   be different (next concept).

### Best practices

- Type function parameters and return values; let TypeScript infer the rest.
- Use union types (`'standard' | 'lockedOut'`) instead of free strings for fixed choices.

### Production recommendations

Keep strict mode on and the type-check as a required CI check. Treat a new `any` in review as a
question, not a fix.

### Told three ways

- **To a junior engineer:** a type says what a value is; `tsc` tells you when they do not match.
- **To a senior engineer:** strict TypeScript moves a class of [bugs](../glossary.md#bug) from run time to build time; keep
  `any` rare and explained.
- **In an interview:** "TypeScript adds types that the compiler checks before running. This
  repository runs in strict mode and type-checks every pull request; [page objects](../glossary.md#page-object) type their [locators](../glossary.md#locator)
  and methods, so a wrong argument fails the build."

### Questions

- **Interview:** What does `any` do, and why avoid it?
  <details><summary>Answer</summary>It turns type checking off for that value, so mistakes come back.</details>
- **Coding:** Type this function: `function total(prices) { return prices.reduce((a, b) => a + b, 0); }`.
  <details><summary>Answer</summary>`function total(prices: number[]): number { … }`</details>
- **Scenario:** `pnpm typecheck` fails on a file you did not change. First step?
  <details><summary>Answer</summary>Read the file and line in the error; a change you made elsewhere
  may have changed a type it uses.</details>

## Concept: interfaces, and checking data from outside

### What it is

An **interface** (or a `type`) describes the shape of an object: which named values it has, and of
what type. The library **zod** checks, while the program runs, that data from outside really has that
shape: a server's reply, a file, an environment variable.

### Why we need it

An interface tells the compiler what you expect. Only a run-time check tells you whether a real
server's reply matches. Tests that trust a reply blindly report confusing errors far from the cause.

### Simple explanation

```ts
interface Product {
  name: string;
  priceCents: number;
  stock?: number; // the ? means it may be missing
}

const backpack: Product = { name: 'Sauce Labs Backpack', priceCents: 2999 };

// At run time, check data from outside with zod, and get the same type back.
import { z } from 'zod';
const productSchema = z.object({ name: z.string(), priceCents: z.number().int().min(1) });
const parsed = productSchema.parse(await response.json()); // throws, naming the bad field, if it does not match
```

### Analogy

An interface is the packing list on a delivery note. A zod check is opening the box and counting. The
note says ten, the box has nine, and you find out at the door, not when you are building the shelf.

### Diagram

```mermaid
flowchart LR
  S[Server reply: unknown] --> Z{zod: does it match the schema?}
  Z -- yes --> T[Typed data: name, priceCents]
  Z -- no --> E["error naming the field: priceCents expected number"]
```

### Real-world example

A weather app expects `temperature` as a number. One day the provider sends `"21°C"` as text. With a
schema check, the app logs "temperature: expected number" at once; without it, a chart quietly breaks.

### Enterprise and production example

Teams validate every **boundary** (where data enters their code: [HTTP](../glossary.md#http), files, queues, settings) with a
schema, and generate types from it, so the type and the check can never disagree.

### In this repository

`AGENTS.md` makes it a rule: zod at every boundary where data comes from outside. The order service's
reply shapes are zod schemas in [`apps/order-service/src/api.ts`](../../../apps/order-service/src/api.ts),
for example `apiError = z.object({ error: z.string().min(1) })`. Interfaces describe shapes inside the
code, such as `Question` in [`packages/interview-learning/src/types.ts`](../../../packages/interview-learning/src/types.ts).

### When to use it and when not to

- Use an interface for objects your own code creates and passes around.
- Use a zod schema (and its type) for anything that arrives from outside.
- Do not validate the same data again at every step inside your code; once at the boundary is enough.

### Advantages and disadvantages

| Advantages                                           | Disadvantages                               |
| ---------------------------------------------------- | ------------------------------------------- |
| Interfaces: free, checked before running             | Interfaces: say nothing about real data     |
| zod: real data checked, clear errors, types for free | zod: a small cost each time data is checked |

### Common mistakes

1. Writing `as Product` to tell the compiler "trust me" about a server reply. That is a promise, not a
   check.
2. An interface and a schema for the same data that drift apart; derive the type from the schema
   (`z.infer<typeof productSchema>`).

### Best practices

- Parse once at the edge; pass typed data inside.
- Let the error name the field: zod does, so do not catch and hide it.

### Production recommendations

Validate [API](../glossary.md#api) replies in the client, not in each test, so every test gets a clear error when the
server changes. This repository's API clients do that.

### Told three ways

- **To a junior engineer:** an interface describes the shape; zod checks real data has that shape.
- **To a senior engineer:** types are compile-time promises; schemas at the boundaries make them
  true at run time, with types derived from the schemas.
- **In an interview:** "Interfaces describe shapes inside the code; data from outside is parsed with
  zod at the boundary, as AGENTS.md requires here. A changed API then fails with the field's name, in
  the client, instead of a confusing [assertion](../glossary.md#assertion) later."

### Questions

- **Interview:** Interface versus zod schema?
  <details><summary>Answer</summary>An interface is checked by the compiler and disappears at run
  time; a zod schema checks real data while the program runs.</details>
- **Coding:** Write a zod schema for `{ sku: string, stock: number }` where stock is a whole number of 0
  or more.
  <details><summary>Answer</summary>`z.object({ sku: z.string(), stock: z.number().int().min(0) })`</details>
- **Scenario:** A test fails with "cannot read properties of undefined" deep inside a helper. What
  would have helped?
  <details><summary>Answer</summary>Parsing the server reply with a schema at the boundary, which
  would have named the missing field.</details>

## Exercises

1. Write an interface `User` with `name`, `password` and an optional `lockedOut`.
2. Give the `cart.js` functions from the last chapter types, and rename the file `cart.ts`.

## Hands-on lab

In `login.page.ts`, change `await this.username.fill(username);` to
`await this.username.fill(42);`. Run `pnpm typecheck` and read the error, then undo the change.

## Mini project

Write a zod schema for one SauceDemo product (name, description, price in cents), parse a correct and
a broken object with it, and print both results.

## Quiz

1. What checks types? <details><summary>Answer</summary>The TypeScript compiler, `tsc`.</details>
2. Does a type check server data at run time? <details><summary>Answer</summary>No; a schema such as zod does.</details>
3. What does `?` after a property mean? <details><summary>Answer</summary>It may be missing.</details>

## Flashcards

| Front       | Back                            |
| ----------- | ------------------------------- |
| Type        | What kind of value something is |
| Interface   | The shape of an object          |
| Strict mode | The compiler's strictest checks |
| zod         | Checks outside data at run time |

## Summary

TypeScript labels values with types and checks them before running. Interfaces describe shapes;
zod checks that real data from outside has them. Strict mode, no unexplained `any`, schemas at the
boundaries.

## Revision

In a week, write an interface and the matching zod schema from memory, and say which one runs.

## See also

- [Test frameworks and testing concepts](10-frameworks-and-concepts.md), next.
- [Framework design](../03-framework-design.md) and [API testing](../04-api-testing.md).
