# FAQ

Short answers to the questions people ask first. Each links to the page with the long answer.

## Getting started

**Do I need to know Playwright or TypeScript first?**
No. The [learning path](learning/README.md) starts from locators and builds up; the
[installation guide](setup/installation.md) assumes nothing beyond a computer and an internet
connection.

**Does anything here cost money?**
No. Every tool is open source, the demo sites are public, and the AI model runs on your own machine.

**What is the smallest thing I can run?**
`npx pnpm quickstart`: it checks your machine, installs, and runs the unit tests and one smoke test.

**Which operating systems does it run on?**
Windows, macOS and Linux. CI runs on Linux (GitHub Actions) and Windows (Jenkins, Azure DevOps).

## The tests

**Why do some tests say "skipped: target-down"?**
They test a public demo site that was not answering. A site being down is not a test failure, so its
specs are skipped with that note instead.

**Why does one test fail on my machine but pass in CI (or the other way round)?**
Usually timing, screen size or fonts. Screenshot comparisons in particular are made per operating
system. See [troubleshooting](troubleshooting.md) and [lessons from CI](ci-lessons.md).

**How do I run one test?**
`npx pnpm --filter @aiqa/playwright-framework exec playwright test -g "part of the title"`, or click
the green arrow next to it in VS Code with the Playwright extension.

**What does "flaky" mean, and how is it found?**
A test that fails and then passes on retry with no code change. The run history marks it, and
`npx pnpm aiqa flaky` lists the worst ones; the flaky-test hunter agent suggests a likely cause.

## Self-healing and AI

**Will self-healing hide real bugs?**
It is built not to. A heal must match exactly one element and score above a threshold against what
the element looked like before; every heal is written to an audit trail; by default (`HEAL_MODE=suggest`)
it only reports, and a code change only happens as a patch a person accepts.

**Does the AI send my code or data anywhere?**
Not by default. AI is off until you set `AI_ENABLED=true`, and then it uses a model on your own
machine through Ollama.

**What if the model is wrong?**
Every agent answers from its rules first, the model's answer is checked (numbers, names and selectors
against the input), and anything it cannot back up is thrown away for the rule-based answer. Each
agent is measured nightly against labelled cases.

## CI and running at scale

**Why three CI systems?**
Because teams use different ones. The same suites and reports run on GitHub Actions, Azure DevOps and
Jenkins; see [CI/CD set-up](setup/ci-cd.md).

**Can a team run this on its own Kubernetes cluster?**
Yes, starting from the Helm chart; [enterprise deployment](enterprise-deployment.md) lists what to
change for shared infrastructure.

**Where is the honest list of what does not work yet?**
[STATUS](STATUS.md), under "Not run yet" and "Known gaps".
