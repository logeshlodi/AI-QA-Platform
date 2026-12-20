# 0022. Integrations: one adapter interface, dry run first, hosts from settings, recorded responses in CI

Date: 2026-12-21. Status: accepted, as built in Phase 12, Sprints I0 to I8
([integrations-plan.md](../integrations-plan.md)).

## Context

Phase 12 connects the platform to services it does not own: Jira and Azure Boards for stories and
bugs, TestRail, Xray and Zephyr Scale for results, Confluence and the GitHub Wiki for the knowledge
index, Slack, Teams and e-mail for run messages, and GitHub for the pull request an approved spec can
open. Each of them is used by other people. A write there reaches a team and cannot be taken back, a
token in a log is a token anyone can use, and CI cannot hold an account for every vendor. Three
earlier decisions bound the design: AI is optional and every AI path has a fallback (ADR 0004), people
approve writes (ADR 0014, ADR 0016), and the security gates fail a pull request that leaks a secret
(ADR 0013).

## Decision

All of it lives in one package, `@aiqa/integrations`, built on four rules:

- **One interface per kind of service.** Trackers implement `TrackerAdapter` (read a story, create a
  bug, attach evidence, link, comment); test-management tools implement `TestManagementAdapter`
  (read a case, publish results). Callers use the interface, and an in-memory tracker follows it, so
  other packages test against it without a server.
- **One client enforces the rules.** Every request goes through `IntegrationClient`
  (`src/http.ts`): a host no setting names is refused before anything is sent or printed, only
  HTTPS leaves the machine, redirects are not followed, a write is a dry run unless the command was
  given `--send`, secrets are masked in every printed request and error, and every answer is checked
  with zod. No adapter can forget a rule, because no adapter reimplements one.
- **Settings decide what is on.** An integration is on only when all its variables are set
  (`src/settings.ts`); half a configuration is an error that names what is missing. A fresh clone
  reaches nobody.
- **CI never calls a real service.** Adapters are tested against a replay server answering with
  recordings made from each vendor's published examples (`recordings/`); a request no recording
  matches fails. Each adapter is also run once by hand against a real account, recorded in
  `docs/STATUS.md`.

What comes back is data: story text, comments and pages are marked untrusted for the agents and the
index, and text written back is escaped into the vendor's format (`textToAdf`, `textToHtml`), so it
cannot add links, mentions or scripts.

## Alternatives considered

- **Each vendor's SDK.** Seven SDKs, each with its own HTTP stack, retries and logging, would each
  need the host check, the dry run and the masking added, and would add dependencies to licence-check
  and update. The APIs used are small REST calls, so plain `fetch` behind one client is less code.
- **Mocks in each test instead of recordings.** A mock says what the test author believes the API
  does. A recording from the vendor's own examples is closer to what it does, and one replay server
  serves every adapter's tests and a person trying an adapter by hand.
- **Sending by default, with a `--dry-run` flag.** The safe action must be the one that happens when
  a flag is forgotten, so the flag is `--send`.
- **A workflow tool (Zapier, n8n) instead of code.** It would move the rules out of reach of the
  tests and add an account to every set-up.

## Consequences

- A new integration is an adapter, its settings and its recordings; the rules come with the client.
- Recordings can drift from a vendor's API. The zod check names the service and the field when they
  do, and the hand runs are the check that they still match.
- Every write command has a dry run that prints the request, which makes the commands easy to learn
  and to review, and slower to use: `--send` is one more word on purpose.
- Opening a pull request on approval (`aiqa automate-approve --pr`) goes through the same client to
  github.com only, off by default and a dry run without `--send`.
