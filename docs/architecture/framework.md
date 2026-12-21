# Architecture: the framework

How the packages fit together, what happens from `pnpm test:ui` to a recorded run, and how test data
is made. The [overview](../architecture.md) has the layers and patterns in brief.

## Components

Each box is a package; arrows show who imports whom. Imports only go down, and ESLint enforces the
two rules that matter most: `shared` never imports Playwright, and the engines never import a test
runner.

```mermaid
flowchart TB
  subgraph apps[Apps]
    WEB[apps/web: dashboard, chat, admin]
    DOCS[apps/documentation]
    SVC[apps/order-service: system under test]
  end
  subgraph frameworks[Frameworks and specs]
    PWF[playwright-framework: fixtures, pages, flows, UI specs]
    APIF[api-framework: REST, GraphQL, SOAP]
    DATAF[data-framework: Postgres, MongoDB, Kafka, RabbitMQ, gRPC]
    MOBF[mobile-framework: Appium, screen objects]
    LOAD[load-tests: k6]
    CLI[cli: aiqa]
    MCP[mcp-server]
  end
  subgraph agents[Agents and UI parts]
    AG[ai-agents: runtime, agents, evals]
    DASH[dashboard: React components]
  end
  subgraph engines[Engines: plain TypeScript, no test runner]
    HEAL[self-healing-engine]
    AIE[ai-engine]
    REP[reporting-engine]
    TDE[test-data-engine]
  end
  SHARED[shared: env config, targets, logger, errors]
  WEB --> DASH & AG & REP
  PWF & MOBF --> HEAL
  PWF & APIF & DATAF & MOBF & LOAD --> REP
  DATAF --> TDE
  CLI --> AG & REP & TDE
  MCP --> AG
  AG --> HEAL & AIE & REP & TDE
  HEAL & AIE & REP & TDE --> SHARED
  PWF -. tests .-> SITES[(Public demo sites)]
  DATAF -. tests .-> SVC
```

## Execution flow: one UI run

What happens, in order, when a UI suite runs. The same shape holds for the API, data and mobile
suites; only the fixtures differ.

```mermaid
sequenceDiagram
  autonumber
  participant Dev as pnpm test:ui
  participant PW as Playwright Test
  participant Cfg as playwright.config.ts
  participant Fx as Fixtures (src/fixtures)
  participant Spec as Spec
  participant PO as Page object
  participant Heal as Healer
  participant Rep as History reporter
  Dev->>PW: run
  PW->>Cfg: load projects, reporters, retries, timeouts
  Cfg->>Cfg: loadEnv(): read and validate settings (zod)
  PW->>Fx: set up what the test asks for
  Fx->>Fx: target health check (down: skip with target-down)
  Fx->>Fx: page objects, healing, seeded data, network log
  PW->>Spec: run the test
  Spec->>PO: act (login, add to cart, ...)
  PO->>Heal: locate(key, locator)
  alt element found
    Heal-->>PO: locator, fingerprint saved for next time
  else element lost
    Heal->>Heal: heal or refuse, then audit event and report attached
    Heal-->>PO: healed locator (runtime mode) or a clear error with the suggested fix
  end
  Spec->>Spec: web-first assertions
  PW->>Rep: onTestEnd (status, retries, duration, annotations)
  PW->>Rep: onEnd
  Rep->>Rep: write the run to the store, rebuild the dashboard, push metrics if a gateway is set
```

## Test data flow

Data is made per test, valid by construction and reproducible from a seed, so a failure can be
replayed exactly.

```mermaid
flowchart LR
  SEED[seed: AIQA_SEED or random, recorded on the test] --> B[builders: aCustomer, aProduct, anOrder]
  B --> SC["shop(): customers, catalogue and orders that reference each other"]
  AI{AI_ENABLED?} -- yes --> GEN[generateOr: the model writes a record] --> CHK[zod schema check]
  AI -- no --> B
  CHK -- valid --> SC
  CHK -- invalid --> B
  SC --> FX[data-framework fixtures: stockProducts inserts into Postgres]
  SC --> CLI[aiqa data: JSON for manual or exploratory testing]
  FX --> TEST[the test places orders through HTTP or Kafka]
```

`build()` validates every record against its schema, so a builder cannot hand a test invalid data by
accident; `buildUnchecked()` is the explicit way to make bad data for negative tests.
