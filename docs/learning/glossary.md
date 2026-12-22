# Glossary

The words the learning chapters use, each explained in plain English. A chapter links a word here
the first time it uses it; `pnpm learning:writing` checks that it does. Each entry is a `###`
heading with the word, an optional _Also:_ line with other forms of it, and the explanation.

## A to C

### ADR

_Also: ADRs, architecture decision record, architecture decision records_

Architecture decision record: a short document that records one important choice, why it was made,
what it costs, and what was rejected. This repository keeps them in `docs/adr`.

### Agile

A way of working in short cycles (sprints) that each deliver a small, working piece of software,
instead of one long project with a single release at the end.

### AI

Artificial intelligence: here, mostly large language models that read and write text and code, used
to plan, write and repair tests, always with a person reviewing the result.

### AJAX

Asynchronous JavaScript and XML: a page fetching data in the background and updating itself without
reloading. Today the data is usually JSON, but the name stuck.

### API

_Also: APIs_

Application programming interface: the way one program asks another for data or actions, usually
over the network with HTTP. Testing an API means sending it requests and checking its answers.

### Assertion

_Also: assertions_

The "check" step of a test: a line that compares what happened with what should happen, such as
`expect(title).toHaveText('Products')`. The test fails when an assertion does not hold.

### ATDD

Acceptance test-driven development: the team agrees the acceptance tests for a story before it is
built; the story is done when they pass.

### Automation

_Also: automated, automated test, automated tests_

Tests run by a program instead of a person. They repeat the same checks quickly on every change.

### BDD

Behaviour-driven development: the team describes how software should behave in examples everyone
can read, often in Gherkin, and those examples become tests.

### BM25

Best Matching 25: the usual way search engines rank documents by the words they share with the
question, giving more weight to rare words.

### Boundary value analysis

_Also: boundary value, boundary values_

Testing the values at the edges of an allowed range (for 1 to 99: 0, 1, 99 and 100), because
mistakes cluster at edges.

### Bug

_Also: bugs, defect, defects_

A difference between what software does and what it should do.

### Bug report

_Also: bug reports_

A written description of one bug: title, steps to reproduce it, expected and actual results,
environment and evidence.

### CD

_Also: continuous delivery_

Continuous delivery: every change that passes CI can be released at any time, often automatically.

### Charter

_Also: charters_

One line that sets the goal of a time-boxed exploratory testing session: what to explore, with
what, to find what.

### CI

_Also: continuous integration_

Continuous integration: every change is built and tested automatically, usually on every push or
pull request.

### CLI

_Also: command-line interface_

Command-line interface: a program you use by typing commands, such as `pnpm aiqa quiz`.

### Commit

_Also: commits_

A saved snapshot of files in Git, with a message saying what changed and why.

### Compiler

The program that checks and translates code before it runs. For TypeScript it is `tsc`.

### Conventional Commits

A rule for commit messages: `type(scope): what changed`, such as `fix(cart): show the total`.

### CPU

Central processing unit: the chip that runs programs. Tests slow it down on purpose to act like a
cheap phone.

### CSS

_Also: CSS selector, CSS selectors_

Cascading Style Sheets: the language that styles web pages. A CSS selector such as `.btn-primary`
finds elements by their styling classes, which change when the design changes.

### CSV

Comma-separated values: a text file of rows, with commas between the fields. Spreadsheets can
open it.

## D to H

### DAST

Dynamic application security testing: attacking a running application to find weaknesses, for
example with a scanner such as ZAP.

### Data-driven testing

_Also: data-driven_

One test body run once for each row of a data file or table.

### Definition of done

The checks a piece of work must pass before the team calls it finished.

### DOM

Document Object Model: the page as a tree of elements that scripts and test tools read and change.

### DSL

Domain-specific language: a small language made for one job, such as Karate's language for API tests.

### E2E

_Also: end-to-end_

End-to-end: a test that uses the whole system the way a user does, usually through the browser.

### Equivalence partitioning

_Also: equivalence partition, equivalence partitions_

Splitting the possible inputs into groups the software should treat the same way, and testing one
value from each group.

### Exit code

_Also: exit codes_

The number a program returns when it stops: 0 means success, anything else means failure. CI uses
it to decide whether a step passed.

### Exit criteria

_Also: entry criteria, entry and exit criteria_

The conditions for a testing stage to start (entry) or to count as finished (exit).

### Exploratory testing

_Also: exploratory_

Learning, designing and running tests at the same time, steered by what you notice.

### Fixture

_Also: fixtures_

Something a test needs, set up for it before it runs and cleaned up after, such as a fresh browser
page.

### Flaky test

_Also: flaky, flaky tests_

A test that sometimes passes and sometimes fails without any change to the code.

### Gherkin

The `Feature / Scenario / Given / When / Then` format for writing behaviour as examples.

### Git

A tool that records the history of a folder of files in commits.

### GitHub

A website that keeps a shared copy of a Git repository and adds pull requests, reviews and checks.

### GUI

Graphical user interface: windows and buttons you click, as opposed to typing commands.

### HAR

_Also: HAR file, HAR files_

HTTP Archive: a file that records a browser's network traffic, requests and answers, so a test can
replay it later.

### HTML

_Also: HTML report_

Hypertext Markup Language: the language web pages are written in. An HTML report is a test report
you open in a browser.

### HTTP

Hypertext Transfer Protocol: the rules browsers and servers use to send requests and answers.

## I to R

### Interface

_Also: interfaces_

In TypeScript, a description of the shape of an object: which named values it has, and their types.

### IP address

_Also: IP_

Internet Protocol address: the number that identifies a machine or container on a network, such as
`10.244.0.12`.

### JavaScript

_Also: JS_

The programming language of the web, also run outside browsers by Node.js.

### JSON

JavaScript Object Notation: a text format for data, such as `{ "name": "Backpack", "price": 29.99 }`.

### JVM

Java Virtual Machine: the program that runs Java, and other languages built on it such as Kotlin and
Scala.

### JWT

_Also: JSON Web Token, JWTs_

JSON Web Token: a signed token that says who a user is and what they may do, sent with each request.

### Keyword-driven testing

_Also: keyword-driven_

Tests written as lists of keywords ("Sign in as", "The page title is"), each keyword implemented
once in code.

### KPI

_Also: KPIs_

Key performance indicator: a number a team watches to see how it is doing, such as the pass rate.

### Locator

_Also: locators_

In Playwright, a way to find an element on a page, such as `getByRole('button', { name: 'Login' })`.

### MB

Megabyte: about a million bytes. Page weight is often given in MB.

### MCP

Model Context Protocol: an open standard that lets an AI assistant use tools and data from other
programs, such as a browser or this repository's test tools.

### Merge conflict

_Also: merge conflicts_

Two branches changed the same lines; Git needs a person to choose the result.

### Node.js

A program that runs JavaScript outside a browser. Test tools such as Playwright run on it.

### OS

_Also: operating system, operating systems_

Operating system: Windows, macOS, Linux, Android or iOS, the software that runs a computer or phone.

<<<<<<< HEAD
=======

### OTLP

OpenTelemetry Protocol: how programs send traces, metrics and logs to a collector or backend.

> > > > > > > origin/main

### OWASP

Open Worldwide Application Security Project: a non-profit that publishes security guides such as the
Top 10 lists of the most common web and API weaknesses.

### Page object

_Also: page objects, page object model, POM_

A class that holds one page's locators and the actions a user takes on it, so tests call the class
instead of repeating selectors.

### PDF

Portable Document Format: a file that looks the same on every computer and printer.

### Playwright

A tool from Microsoft that drives real browsers (Chromium, Firefox, WebKit) for testing, with its
own test runner.

### PR

_Also: PRs, pull request, pull requests_

Pull request: a request to merge a branch into the main line, reviewed and checked before it merges.

### Precondition

_Also: preconditions_

What must be true before a test case's first step, such as "signed in as standard_user".

### Priority

How soon a bug must be fixed. Severity is how bad it is; the two are set separately.

### Production

The real system that customers use, as opposed to a test copy.

### Promise

_Also: promises_

In JavaScript, a value that will arrive later, such as the result of a click or a page load.

### QA

Quality assurance: the work of making sure software is good enough before and after it ships. Testing
is a large part of it.

### Quarantine

A list of tests that cannot be trusted right now: they are left out of the gate, not deleted, until
someone fixes them.

### RAG

_Also: retrieval-augmented generation_

Retrieval-augmented generation: finding the passages that answer a question first, then giving them to a
language model so its answer is based on them.

### README

The file a folder's documentation starts with, `README.md`. GitHub shows it on the folder's page.

### Repository

_Also: repositories, repo_

A folder of files together with its Git history.

### REST

Representational state transfer: a common style of web API, where each URL names a thing and HTTP
methods (GET, POST, PUT, DELETE) act on it.

### Runner

_Also: test runner_

The part of a test framework that finds tests, runs them (often in parallel) and reports the results.

In CI, a runner is something else: the machine a pipeline's job runs on, such as GitHub's
`ubuntu-latest`.

## S to Z

### SAST

Static application security testing: tools that read source code to find security mistakes, without
running it. This repository runs Semgrep and CodeQL.

### Screenplay

A way to structure tests: actors with abilities perform tasks and ask questions.

### SDK

Software development kit: a library and tools for using a service or standard from your code.

### SDLC

Software development life cycle: the stages software goes through, from plan to maintenance.

### Severity

How bad a bug's effect is: critical, major, minor. Priority is how soon to fix it.

### Shift-left

_Also: shift-right_

Shift-left means testing earlier (requirements, the developer's branch); shift-right means
continuing to test after release (monitoring, canary releases).

### Smoke test

_Also: smoke tests, smoke_

A quick check that software is usable at all, run before anything else.

### SOAP

Simple Object Access Protocol: an older style of web API where requests and answers are XML
documents with a fixed envelope.

### Sprint

_Also: sprints_

In agile teams, a short cycle of one to four weeks that ends with working software.

### STLC

Software testing life cycle: the testing stages inside the SDLC, from requirement analysis to closure.

### Strict mode

TypeScript's strictest set of checks, which refuse vague code such as a value that might be missing.

### TDD

Test-driven development: write a failing test, write just enough code to pass it, then tidy the code.

### Terminal

_Also: command line, shell_

A window where you type commands instead of clicking.

### Test case

_Also: test cases_

A written check: an id, a title, preconditions, steps and the expected result of each step.

### Test framework

_Also: test frameworks_

A library and rules for writing and running tests: a runner, assertions, fixtures and reports.

### Test pyramid

_Also: pyramid_

A picture of a healthy test suite: many fast unit tests, fewer API tests, few slow E2E tests.

### TLS

Transport Layer Security: the encryption behind `https://`, so nobody on the way can read or change
the traffic.

### Trace

_Also: traces, trace.zip_

Playwright's recording of a test run: every step, with screenshots, network calls and the page as it
was. Opened with `npx playwright show-trace`.

In observability, a trace is something else: one request followed across services, as a tree of timed
steps (spans), shown in tools such as Jaeger or Tempo.

### Traceability

_Also: traceability matrix_

Links between each requirement and the tests that check it, in both directions.

### TypeScript

_Also: TS_

JavaScript with types that a compiler checks before the code runs.

### UI

_Also: user interface_

User interface: the screens, buttons and text a person uses.

### Unit test

_Also: unit tests_

A test of one small piece of code, such as one function, on its own and in milliseconds.

### URL

_Also: URLs_

Uniform resource locator: the address of a page or file on the web, such as
`https://www.saucedemo.com/`.

### UX

_Also: user experience_

User experience: how easy and pleasant a product is to use, not only whether it works.

### VM

_Also: virtual machine_

Virtual machine: a computer simulated in software, with its own operating system, running on a real one.

### VS Code

_Also: VS_

Visual Studio Code: a free code editor from Microsoft, with extensions for Playwright, ESLint and
more.

### W3C

World Wide Web Consortium: the group that writes web standards, including WebDriver, the standard
Selenium uses to drive browsers.

### Waterfall

A way of working where each SDLC stage runs once, in order, for the whole project.

### WCAG

_Also: AA, AAA_

Web Content Accessibility Guidelines: the rules for accessible web pages, met at level A, AA (the usual
target, and what many laws ask for) or AAA.

### XML

Extensible Markup Language: a text format for data written with tags, such as `<price>29.99</price>`.

### YAML

YAML Ain't Markup Language: a text format for settings, written with indentation, such as
`ci.yml` and `stack.compose.yml`.

### zod

A TypeScript library that checks, while the program runs, that data from outside has the expected
shape.
