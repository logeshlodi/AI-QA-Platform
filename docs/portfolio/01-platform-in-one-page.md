# I built an AI-assisted test platform, and made every AI step prove itself

Most talk about AI in testing is a demo: a model writes a test, the test passes once, everyone claps.
I wanted to know what it takes to put AI into a real test platform without making the results less
trustworthy. So I built one, in the open:
[AI-QA-Platform](https://github.com/logeshlodi/AI-QA-Platform).

## What it is

A Playwright and TypeScript monorepo. It tests public practice sites (SauceDemo, Restful-Booker) and
an order service of its own with Postgres, MongoDB, Kafka, RabbitMQ, gRPC and GraphQL behind it. The
same suites run in Jenkins, Azure DevOps and GitHub Actions. On top of that sit three AI layers:

- **Self-healing locators** that repair a broken selector only when one element clearly matches, and
  turn the fix into a patch a person approves.
- **Agents** for triage, flaky tests, accessibility, test data, planning, generating specs, API cases,
  bug reports and release notes, each with a rules-only path and an eval.
- **Retrieval over the repository**, so an agent answers from the project's own docs and code, with
  citations.

## Four rules I kept

1. **AI is optional.** Every suite runs green with no model. The default model runs on my laptop
   through Ollama, so no page content leaves the machine and nothing costs per call.
2. **Rules first.** An agent answers in plain code when one clear signal decides, and asks the model
   only for the rest. The Triage agent's rules settle most of its labelled failures on their own,
   and every one they settle is right.
3. **Nothing rewrites source on its own.** A heal, a generated spec or a fix becomes a pull request
   or a prompt that waits for a yes.
4. **Every agent has an eval with a gate,** and a model judge is trusted only after it scores a known
   good sample above the gate and a known poor one below it.

## What it found

Building a platform is also testing one. Killing Kafka's pod while 300 orders arrived lost 7 of them,
because the broker kept its log inside the pod. A spec that paged orders oldest first found that
cursors kept milliseconds while Postgres keeps microseconds. Two first-time Keycloak consents at once
broke every later approval. Each is written up, fixed and covered by a test now.

## See it

- [The live demo](https://logeshlodi.github.io/AI-QA-Platform/demo/): the dashboard, runs, heal
  audit and agent runs on recorded data, no sign-in.
- [The case study](../case-study.md), with the numbers and where each one comes from.
- [The architecture PDF](https://logeshlodi.github.io/AI-QA-Platform/architecture.pdf).

The next four posts go one layer deeper each: self-healing, testing AI features, RAG and agents, and
turning a written test case into a spec.
