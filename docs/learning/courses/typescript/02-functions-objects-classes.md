# TypeScript for QA 2: functions, objects and classes

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Beginner to intermediate
- **Prerequisites:** [Types in depth](01-types-in-depth.md)
- **Learning objectives:** by the end you can
  - write typed functions with optional and default parameters, and work with objects and arrays
    without changing them by accident;
  - build a class with a constructor, `readonly` and `protected` members, and an abstract base;
  - choose between inheritance, composition and an [interface](../../glossary.md#interface), and know what a decorator is.

## Concept: typed functions, objects and arrays

### What it is

A typed function names the type of each parameter and of the value it returns. Objects and arrays are
the data that test code passes around: users, products, rows of test data. `readonly` and `as const`
stop that data being changed by accident.

### Why we need it

Test helpers are called from many tests. A typed signature tells every caller what to pass and what
comes back, and the [compiler](../../glossary.md#compiler) checks every call. Shared data that one test changes breaks the next one.

### Simple explanation

```ts
// Parameters and return type are written; the body's types are inferred.
function priceWithTax(price: number, rate = 0.08): number {
  return Math.round(price * (1 + rate) * 100) / 100;
}

// An optional parameter (?) may be missing; a default (= 0.08) fills it in.
function greet(name: string, title?: string): string {
  return title ? `${title} ${name}` : name;
}

// Destructuring with types: pull fields out of an object parameter.
function login({ username, password }: { username: string; password: string }): void {}

// Arrays: map, filter and find return new values and leave the original alone.
const prices: readonly number[] = [29.99, 9.99, 15.99];
const total = prices.reduce((sum, p) => sum + p, 0);
const cheap = prices.filter((p) => p < 20); // a new array; prices is unchanged
// prices.push(1); // error: push does not exist on a readonly array

// Spread copies; it does not change the original.
const base = { username: 'standard_user', password: 'secret' };
const lockedOut = { ...base, username: 'locked_out_user' };
```

### Analogy

A function signature is the label on a vending machine: put in a number and a rate, get out a price.
`readonly` data is a printed menu: everyone reads it, nobody writes on it.

### Diagram

```mermaid
flowchart LR
  IN["price: number, rate = 0.08"] --> F[priceWithTax]
  F --> OUT[number]
  D[readonly test data] --> M["map / filter / spread"]
  M --> N[new value]
  D -. unchanged .-> D
```

### Real-world example

A shared list of test users was sorted in place by one test with `users.sort()`. Another test took
`users[0]` and got a different user depending on which test ran first. Copying (`[...users].sort()`)
or making the list `readonly` fixed it.

### Enterprise and production example

Teams keep test data in frozen or `readonly` structures. They write helpers as small pure functions (the same
input always gives the same output), and test those helpers with fast [unit tests](../../glossary.md#unit-test).

### In this repository

- `packages/playwright-framework/src/data/users.ts` holds the demo site's users as fixed data that
  specs read through [fixtures](../../glossary.md#fixture).
- AGENTS.md asks for "small pure functions with a unit test" for any logic with branches; the package
  `tests/` folders hold those Vitest tests.
- Helpers such as `buildTriageContexts(history: StoredRun[], runId?: string): TriageContext[]` in
  `packages/ai-agents/src/triage/context.ts` show an optional parameter and an explicit return type.

### When to use it and when not to

- Write parameter and return types on anything exported.
- Use defaults for common values; use an options object when there are more than three parameters.
- Do not change a parameter you were given; return a new value.

### Advantages and disadvantages

| Advantages                                          | Disadvantages                          |
| --------------------------------------------------- | -------------------------------------- |
| Callers see what to pass; the compiler checks calls | Longer signatures                      |
| Pure functions are easy to unit test                | Copying large data costs a little time |

### Common mistakes

1. `sort()` or `reverse()` on shared data: they change the array in place.
2. Five positional parameters, called with the wrong order.
3. A spread copy that is only one level deep: nested objects are still shared.

### Best practices

- An options object for many parameters: `createOrder({ items, coupon })`.
- `structuredClone(value)` for a deep copy of plain data.

### Production recommendations

Turn on `noUnusedParameters` and explicit return types for exported functions in lint, so signatures
stay honest as code changes.

### Told three ways

- **To a junior engineer:** say what goes in and what comes out; never change data you were given.
- **To a senior engineer:** pure, typed helpers with options objects; readonly shared data; unit tests
  for branches.
- **In an interview:** "My helpers are small pure functions with typed signatures, unit tested.
  Shared test data is readonly, so no test can change what another reads. AGENTS.md here asks for
  exactly that."

### Questions

- **Interview:** What is the difference between an optional parameter and a default?
  <details><summary>Answer</summary>Optional may be `undefined` inside the function; a default fills
  in a value when it is missing.</details>
- **Coding:** Return the names of products under 20 from `{ name: string; price: number }[]`.
  <details><summary>Answer</summary>`products.filter((p) => p.price < 20).map((p) => p.name)`</details>
- **Scenario:** Tests pass alone and fail together; a helper sorts the shared users array. Fix it.
  <details><summary>Answer</summary>Sort a copy, `[...users].sort(…)`, and make the array readonly.</details>

## Concept: classes, access modifiers and abstract bases

### What it is

A **class** bundles data (properties) and behaviour (methods); `new` makes an object from it. The
**constructor** runs once when the object is made. **Access modifiers** say who may use a member:
`public` (anyone, the default), `protected` (the class and its subclasses), `private` (the class only).
An **abstract** class cannot be made with `new`; it is a base that subclasses complete.

### Why we need it

[Page objects](../../glossary.md#page-object) are classes: each page has its [locators](../../glossary.md#locator) (data) and its user actions (methods). A base
class holds what every page shares, such as opening its address.

### Simple explanation

```ts
abstract class BasePage {
  // "protected readonly page" declares and sets a property from the parameter in one line.
  constructor(protected readonly page: Page) {}

  protected abstract readonly path: string; // every page must say its address

  async goto(): Promise<void> {
    await this.page.goto(this.path);
  }
}

class InventoryPage extends BasePage {
  protected readonly path = '/inventory.html';
  readonly title: Locator;

  constructor(page: Page) {
    super(page); // run the base constructor first
    this.title = page.getByTestId('title').describe('Page title');
  }
}

// new BasePage(page); // error: cannot create an instance of an abstract class
```

### Analogy

An abstract class is a form template with a blank "address" box. Each page fills in its own address;
the shared instructions ("go to the address") are printed once on the template.

### Diagram

```mermaid
classDiagram
  class BasePage {
    <<abstract>>
    #page: Page
    #path: string
    +goto()
  }
  class InventoryPage {
    #path = "/inventory.html"
    +title: Locator
    +addToCart(name)
  }
  class CartPage {
    #path = "/cart.html"
    +checkout()
  }
  BasePage <|-- InventoryPage
  BasePage <|-- CartPage
```

### Real-world example

A team's page objects each had their own copy of "open the page and wait". When the wait had to change,
twelve files changed. Moving it to one base class made it one change.

### Enterprise and production example

Frameworks keep the base class small (opening the page, a shared header), make the `page` property
`protected` so specs cannot reach around the page object, and mark locators `readonly`.

### In this repository

- `packages/playwright-framework/src/pages/base.page.ts`: `abstract class BasePage` with a
  `protected readonly page`, an abstract `path` and `goto()`.
- `inventory.page.ts`, `cart.page.ts` and `checkout.page.ts` in `src/pages/saucedemo/` extend it.
- `packages/self-healing-engine/src/strategies.ts`: `TestIdStrategy`, `RoleNameStrategy` and others
  are classes with a `readonly name`.

### When to use it and when not to

- Classes for things with state and behaviour together: page objects, clients, engines.
- Plain functions for logic with no state.
- Do not build deep class trees; two levels is usually enough.

### Advantages and disadvantages

| Advantages                                           | Disadvantages                                      |
| ---------------------------------------------------- | -------------------------------------------------- |
| Shared behaviour in one place; members are protected | Deep inheritance is hard to follow and change      |
| `readonly` and `protected` state the design in code  | `this` can surprise when a method is passed around |

### Common mistakes

1. Forgetting `super(page)` in a subclass constructor.
2. A `public page`, so specs use raw locators instead of the page object.
3. A base class that grows into a grab bag of helpers.

### Best practices

- Make members `readonly` unless they must change.
- Keep `private` and `protected` for real boundaries; `#field` is [JavaScript](../../glossary.md#javascript)'s own private field.

### Production recommendations

Review new base-class methods carefully: everything in a base class is inherited by every page, so
it must be true of every page.

### Told three ways

- **To a junior engineer:** a class is a template for objects; `extends` reuses another class.
- **To a senior engineer:** a small abstract base with a protected page, readonly locators, intent
  methods; shallow trees.
- **In an interview:** "Page objects extend a small abstract BasePage. It keeps the page protected and
  makes each page declare its path. Locators are readonly properties and actions are methods named for
  the user's intent. That is how this [repository](../../glossary.md#repository)'s SauceDemo pages are built."

### Questions

- **Interview:** `protected` versus `private`?
  <details><summary>Answer</summary>`protected` is visible to subclasses; `private` only to the class itself.</details>
- **Coding:** Write a subclass `LoginPage` with path `/` and a readonly `username` locator.
  <details><summary>Answer</summary>`class LoginPage extends BasePage { protected readonly path = '/'; readonly username = this.page.getByLabel('Username'); }`</details>
- **Scenario:** A spec calls `inventory.page.locator('.btn')`. What would stop that?
  <details><summary>Answer</summary>Making `page` protected in the base class, as here.</details>

## Concept: inheritance, composition, interfaces and decorators

### What it is

**Inheritance** (`extends`) says "is a": an inventory page is a page. **Composition** says "has a": an
inventory page has a header. An **interface** with `implements` says "can do": every healing strategy
can propose candidates. A **decorator** (`@name` above a class or method) wraps it with extra
behaviour, such as logging or timing.

### Why we need it

Choosing the wrong one makes code hard to change. A header shared by every page is better as a
component the pages hold than as a base class they all inherit.

### Simple explanation

```ts
// Composition: the page has a header component.
class InventoryPage extends BasePage {
  readonly header = new HeaderComponent(this.page);
}

// An interface: many classes, one contract, swappable.
interface HealingStrategy {
  readonly name: string;
  propose(context: HealContext): ElementDescriptor[] | Promise<ElementDescriptor[]>;
}
class TestIdStrategy implements HealingStrategy {
  readonly name = 'testId';
  propose(context: HealContext): ElementDescriptor[] {
    return [];
  }
}

// A decorator (TypeScript 5 standard decorators): wraps a method.
function logged(method: (...args: never[]) => unknown, context: ClassMethodDecoratorContext) {
  return function (this: unknown, ...args: never[]) {
    console.log(`→ ${String(context.name)}`);
    return method.apply(this, args);
  };
}
```

### Analogy

Inheritance is a family tree; composition is a toolbox. A car has an engine (composition); a sports car
is a car (inheritance). Pick the toolbox unless "is a" is truly right.

### Diagram

```mermaid
flowchart TB
  Q{How are they related?}
  Q -- "is a" --> I["extends: InventoryPage extends BasePage"]
  Q -- "has a" --> C["a property: page.header = new HeaderComponent()"]
  Q -- "can do" --> IF["implements: TestIdStrategy implements HealingStrategy"]
  Q -- "wrap with extra behaviour" --> D["a decorator, or a wrapper function"]
```

### Real-world example

A team put shared header actions in a base class. The checkout page has no header, but it inherited
the header actions anyway, and a test called one that could never work. A header component held only by
pages that have a header fixed the design.

### Enterprise and production example

Teams prefer composition and interfaces: components for repeated parts of pages, interfaces so a
strategy or client can be swapped for a fake in unit tests. Decorators appear in frameworks such as
NestJS and Angular, and in some test runners, for metadata.

### In this repository

- Composition: `InventoryPage` holds `readonly header: HeaderComponent` and creates `ProductCard`
  components (`src/components/`).
- Interfaces: `HealingStrategy` in `packages/self-healing-engine/src/strategies.ts`, implemented by five
  strategies; the engine takes a list of them, so a test can pass in its own.
- Decorators: none. This repository uses wrapper functions and [Playwright](../../glossary.md#playwright)'s `test.step` instead, so you
  will meet decorators in other codebases, not here.

### When to use it and when not to

- `extends` only for a true "is a", and only one or two levels deep.
- Composition for repeated parts and shared helpers.
- An interface when there will be more than one version, or a fake in tests.
- A decorator only when the framework expects it; a wrapper function is plainer.

### Advantages and disadvantages

| Advantages                                           | Disadvantages                                         |
| ---------------------------------------------------- | ----------------------------------------------------- |
| Composition and interfaces are easy to swap and test | More small pieces to name and find                    |
| Decorators remove repeated wrapping code             | Decorators hide behaviour; two decorator styles exist |

### Common mistakes

1. A base class for everything, so every page inherits actions it cannot do.
2. An interface with one method used once, adding a file and nothing else.
3. Mixing old `experimentalDecorators` code with [TypeScript](../../glossary.md#typescript) 5 standard decorators.

### Best practices

- "Is a, has a, can do" decides between `extends`, a property and `implements`.
- Pass dependencies in (the constructor takes a strategy list) instead of creating them inside.

### Production recommendations

Design for the test: anything a unit test needs to replace should arrive through a constructor or
parameter typed by an interface.

### Told three ways

- **To a junior engineer:** reuse by holding things (composition) more than by inheriting them.
- **To a senior engineer:** shallow inheritance, components for repeated page parts, interfaces for
  swappable behaviour, dependencies passed in.
- **In an interview:** "I use inheritance for 'is a' and composition for 'has a'. Pages extend a small
  base and hold header and product-card components. Healing strategies implement one interface, so the
  engine can take any list of them, fakes included."

### Questions

- **Interview:** Inheritance or composition for a site header?
  <details><summary>Answer</summary>Composition: a header component held by the pages that have one.</details>
- **Coding:** Write an interface `Notifier` with `send(message: string): Promise<void>` and a fake.
  <details><summary>Answer</summary>`class FakeNotifier implements Notifier { sent: string[] = []; async send(m: string) { this.sent.push(m); } }`</details>
- **Scenario:** A unit test needs the engine without calling a model. How does the design allow it?
  <details><summary>Answer</summary>Pass a strategy list without the model strategy, or a fake strategy.</details>

## Exercises

1. Write `priceWithTax` with an options object `{ price, rate }` and a unit test with three cases.
2. Draw the class diagram of the SauceDemo page objects and their components.

## Hands-on lab

Add a `LoginPage`-style page for a page of your choice: extend `BasePage`, give it a `path`, two
`readonly` locators with `.describe()` and one intent method. Run `pnpm typecheck`.

## Mini project

Write a `Reporter` interface with `onTestEnd(result)`, a console version and a fake that records
results, and a unit test that uses the fake.

## Quiz

1. What does `abstract` stop? <details><summary>Answer</summary>Creating the class with `new`.</details>
2. What does `super(page)` do? <details><summary>Answer</summary>Runs the base class constructor.</details>
3. Does this repository use decorators? <details><summary>Answer</summary>No; it uses wrapper functions and `test.step`.</details>

## Flashcards

| Front        | Back                                    |
| ------------ | --------------------------------------- |
| `readonly`   | Cannot be reassigned after creation     |
| `protected`  | Visible to the class and its subclasses |
| `abstract`   | A base to complete, not to create       |
| Composition  | "Has a": hold another object            |
| `implements` | "Can do": meet an interface's contract  |

## Summary

Type function signatures and keep helpers pure. Page objects are classes extending a small abstract
base, with a protected page and readonly locators. Prefer composition and interfaces to deep
inheritance, and know decorators even though this repository does not use them.

## Revision

In a week, explain "is a, has a, can do" with one example from this repository for each.

## See also

- Next in the course: TypeScript for [QA](../../glossary.md#qa) 3, async code and errors.
- [Page objects in the Playwright course](../playwright/03-fixtures-page-objects-auth.md).
