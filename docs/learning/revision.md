# The revision pack

Short, timed revisions of the learning track, an interview-day plan, mind maps, flashcard sources and
memory tricks. Use it on the revision days of the [60-day plan](60-day-plan.md), or whenever you have
a few minutes.

## Five-minute revision

Say these out loud, without notes. If one takes more than a sentence to start, reread its chapter.

1. The locator order: role and name, label, placeholder, text, test id, CSS last.
2. Why web-first assertions wait, and why `waitForTimeout` is banned.
3. What a fixture is, and what runs after `await use()`.
4. Unit, integration, API, contract, end to end: one sentence each.
5. Why AI output is parsed with a schema before it is used.

## Ten-minute revision

Add these to the five-minute list:

1. Draw the framework's layers: specs, flows, page objects, fixtures, engines, shared. Imports go down.
2. What happens between `pnpm test` and the first test: config, `loadEnv()`, `setup`, `auth`, workers.
3. Three ways to wait for something without a fixed wait: `toHaveURL`, `waitForResponse`, `expect.poll`.
4. The heal modes: off, suggest (the default), runtime.
5. What a pass on retry tells you.

## Thirty-minute revision

Pick three of these and do them, timed:

- Write a page object for a login page from memory, with `.describe()` on each locator.
- Write a spec that mocks one API response with `page.route` and asserts what the user sees.
- Write a zod schema for an API response and the test that uses it.
- Draw a CI pipeline with a quality gate, three UI shards and a merge job.
- Explain the six load shapes (load, stress, spike, volume, soak, breakpoint) and their questions.
- Explain RAG in five steps, from chunking to checked citations.

Then run `pnpm aiqa quiz --count 10` and note every question you miss.

## Sixty-minute revision

1. Twenty minutes: the thirty-minute revision.
2. Twenty minutes: redo two labs from `packages/examples/labs` without looking at the solutions.
3. Twenty minutes: `pnpm aiqa quiz --level advanced --count 15`, answering aloud, then reading the files
   each question names for the ones you missed.

## Interview-day revision

The morning of an interview, about 45 minutes. Do not learn anything new.

1. Read your own notes of the questions you missed (10 minutes).
2. Say aloud the "In an interview" answers from the Playwright course chapters 3, 4, 6 and 8, and from
   the framework course (15 minutes).
3. Tell the story of one bug you found and one test you fixed: what, how you found the cause, what you
   changed, what you learned (10 minutes).
4. Open the repository and be ready to show three things: a page object, a fixture, and a CI run
   (10 minutes).

## Cheat sheets

- [Playwright cheat sheet](../cheat-sheet.md): commands, locators, assertions, the API as this
  repository uses it.
- Each course chapter's flashcard table is a one-glance summary of that chapter.
- [`docs/testing-types.md`](../testing-types.md): every kind of testing, with where it is done here.
- [The glossary](glossary.md): every term the chapters use, in one place.

## Mind maps

### The Playwright framework

```mermaid
mindmap
  root((Framework))
    Specs
      journeys
      smoke
      labs
    Page model
      BasePage
      components
      flows
    Fixtures
      pages
      roles
      checks
      healer
    Config
      projects
      reporters
      retries
    Engines
      healing
      reporting
```

### Kinds of testing

```mermaid
mindmap
  root((Testing))
    Functional
      unit
      integration
      API
      contract
      end to end
    Performance
      browser
      load
      stress
      soak
    Quality
      accessibility
      visual
      security
    Resilience
      chaos
      faults
```

### AI for testers

```mermaid
mindmap
  root((AI))
    Models
      provider interface
      prompts
      schemas
    Retrieval
      chunks
      hybrid search
      citations
    Agents
      tools
      budgets
      approval
    Safety
      evals
      guardrails
      grounding
```

## Flashcards

Every chapter on the template ends with a flashcard table. To make a deck, copy the tables into your
flashcard app, front and back, one chapter per deck. For spaced practice from the terminal,
`pnpm aiqa quiz --topic <topic>` asks questions on each stop of the learning path and names the files
that answer them.

## Memory tricks

- **"Real Label Places Text Tests Last"**: the locator order is role, label, placeholder, text, test id,
  and CSS last.
- **"Wait for what you want"**: never a fixed time; wait for the URL, the response or the text.
- **"Pages find, specs assert"**: page objects hold locators and actions; specs hold the assertions.
- **"Use, then clean"**: in a fixture, everything after `await use()` is the clean-up.
- **"Is a, has a, can do"**: `extends`, a property, or `implements`.
- **"Parse, don't trust"**: outside data and AI output go through a schema first.
- **"Load, Stress, Spike, Soak, Smash"**: normal, too much, sudden, long, until it breaks.
- **"Retry is a clue, not a cure"**: a pass on retry means the test is flaky.

## See also

- [The 60-day plan](60-day-plan.md).
- [The learning path](README.md).
