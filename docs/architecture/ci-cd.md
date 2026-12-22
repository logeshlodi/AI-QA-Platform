# Architecture: CI/CD and deployment

How a change travels from a commit to green pipelines, how three CI systems share one laptop, and
how the stack is deployed. Set-up steps are in [CI/CD set-up](../setup/ci-cd.md).

## CI/CD flow

```mermaid
flowchart LR
  C[Commit pushed to main] --> GHA[GitHub Actions CI]
  GHA --> Q[quality: type-check, lint, unit]
  Q --> PAR[API, UI shards, data, Kafka 4.2, contracts, security, ZAP, perf, load, web, visual, docs, templates]
  PAR --> MERGE[merge shard reports]
  SAT[Saturday 00:30 and 14:00 IST] --> JEN[Jenkins: every stage, then performance] --> LOCK1{Machine lock}
  FRI1[Friday 00:30 IST] --> ADO[Azure DevOps] --> LOCK2{Machine lock}
  FRI2[Friday 14:00 IST] --> AGN[Jenkins agent evals] --> LOCK3{Machine lock}
  LOCK1 & LOCK2 & LOCK3 --> RUN[One build at a time on the laptop: install, suites, Docker stack, emulator]
  RUN --> FREE[Free the machine first, then publish reports]
```

## Sharing one machine

Jenkins and the Azure DevOps agent run as Windows services on the same laptop, and both start and
stop the same Docker stack. Run together, the first to finish takes the stack away from the other.
So each pipeline takes a file lock (`scripts/ci-lock.mjs`) before it starts and frees it first in its
final steps.

```mermaid
sequenceDiagram
  participant J as Jenkins build
  participant L as ci-lock (ProgramData)
  participant A as Azure DevOps build
  J->>L: acquire jenkins-57
  L-->>J: held
  A->>L: acquire ado-61
  L-->>A: wait (jenkins-57 holds it)
  J->>L: release jenkins-57
  A->>L: acquire ado-61
  L-->>A: held
  Note over L: A lock is taken over at once when it is older than the pipelines' time limit,<br/>left by an earlier build of the same system, or taken before the machine last restarted.
```

Each takeover rule came from a real stuck build; [lessons from CI](../ci-lessons.md) has the evidence.

## Deployment

| Where              | How                                   | What runs                                                |
| ------------------ | ------------------------------------- | -------------------------------------------------------- |
| Laptop, Docker     | `pnpm stack:up` (Compose)             | the stack; suites from the host                          |
| Laptop, Kubernetes | `pnpm k8s:up` (kind + one Helm chart) | the stack, Keycloak, the web app; suites as Jobs         |
| GitHub Actions     | services and containers per job       | every suite but the emulator-heavy and laptop-only ones  |
| GitHub Pages       | `docs.yml`                            | the docs site                                            |
| A team's cluster   | the same chart with a values file     | see [enterprise deployment](../enterprise-deployment.md) |
