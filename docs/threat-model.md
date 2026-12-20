# Threat model

What could go wrong with the platform itself, using STRIDE: spoofing, tampering, repudiation,
information disclosure, denial of service and elevation of privilege. It covers the platform and its
AI agents, not the public demo sites it tests. Mitigations link to where they are built; gaps are
marked and are on the roadmap.

## What is being protected

```mermaid
flowchart LR
  DEV[Developer or CI] -- runs --> SUITES[Test suites]
  SUITES -- read and write --> STORES[(Run history, heal audit, agent log)]
  SUITES -- test --> SVC[Order service and its data]
  WEB[Web app] -- signs in through --> KC[Keycloak]
  WEB -- reads --> STORES
  CHAT[Web chat, MCP clients, CLI] --> AG[Agents]
  AG -- read-only tools --> STORES
  AG -- prompts --> MODEL[Local model]
  PAGES[Web pages, error messages, test output] -. untrusted text .-> AG
```

Trust boundaries: the browser and anything it loads, the model's answers, and every text that comes
from outside the repository (pages, error messages, API responses) are untrusted.

## Threats and mitigations

| STRIDE                 | Threat                                                              | Mitigation                                                                                                                                                       | Status                                   |
| ---------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Spoofing               | Someone uses the web app or approves a write without the right role | Keycloak sign-in; approvals only by `platform-admin`; API writes need a `catalog-admin` token                                                                    | In place                                 |
| Spoofing               | A forged or edited token is accepted by the order service           | Signature checked against Keycloak's JWKS; `alg: none`, edited claims, wrong audience refused (tested)                                                           | In place                                 |
| Tampering              | Prompt injection in page text or an error message steers an agent   | Untrusted text labelled as data; agents' tools are read-only; writes need approval                                                                               | Partly: no detector yet                  |
| Tampering              | A healed locator silently changes what a test checks                | Heals only on one clear match above a threshold; every heal audited; code changes only by accepted patch                                                         | In place                                 |
| Tampering              | A malicious dependency enters the build                             | Pinned versions, licence gate, `pnpm audit`, OSV-Scanner, Dependabot                                                                                             | Partly: no SBOM or signing yet           |
| Repudiation            | Nobody can tell who approved a write or what an agent did           | Agent run log; approval recorded with the approver; heal audit; Conventional Commits                                                                             | In place                                 |
| Information disclosure | Code, data or secrets sent to an outside model                      | AI off by default; local model; no secrets used by the suites                                                                                                    | Partly: no masking for hosted models yet |
| Information disclosure | Credentials committed to the repository                             | Only local test credentials exist, in the Compose file; settings from the environment                                                                            | Partly: no secret scanning yet           |
| Denial of service      | An agent loops, or a model call hangs a pipeline                    | Tool-call budget, model timeouts, a pipeline time limit, a machine lock that recovers from dead builds                                                           | In place                                 |
| Denial of service      | A load test aimed at a public site                                  | Load and ZAP only target the repository's own service (contributor rule, review)                                                                                 | In place                                 |
| Elevation of privilege | An agent gains a tool it was not given                              | Each agent receives only its own tools; the MCP server's agent tools write only with `approve: true`, inside the repository; one chat write tool behind approval | In place                                 |
| Elevation of privilege | Generated code runs with the developer's rights and does harm       | Generated specs linted, type-checked and reviewed; run only in the test runner; no shell tool for agents                                                         | Partly: no sandbox yet                   |

## Review

Revisit this page when a hosted model, a new tool that writes, or a new way in (a webhook, an API
for other teams) is added. Each "partly" above has a matching task on the roadmap.
