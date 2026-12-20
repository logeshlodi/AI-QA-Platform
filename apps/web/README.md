# web

The platform's web app (Next.js 16, React 19), behind a Keycloak sign-in, in three areas (decision 3
of the Phase 5 plan: one app):

- **Dashboard**: run history, a run's tests, trends, flaky tests, the heal audit, the agent run log.
  Read-only: nothing is created when a store is missing.
- **Products** (`/products`, Phase 12 Sprint I5): every product that records runs here side by side
  (runs, pass rate, green runs, flaky tests, heals, top failure), as `pnpm aiqa products` prints them.
  A pipeline names its product with `AIQA_PRODUCT`; each name opens `/runs?product=<name>`, whose
  exports keep the filter. Linked from `/kpis`, not in the main navigation.
- **Orchestrated runs** (`/workflows`, Phase 11 Sprint A3): each `pnpm aiqa orchestrate` run, its nine
  steps from requirement to release note with where each stands, and the evidence the steps wrote
  (shown as text). While a run is going, the page updates as each step finishes (server-sent events
  from `/workflows/<id>/events`, which reads the run's own files). Not in the main navigation yet; the
  command prints the run's link.
- **Automate a test case** (`/automate`, Phase 11 Sprint A4): paste a test case (manual steps,
  Gherkin, CSV, a TestRail or Xray export) and it is read back step by step, the way
  `pnpm aiqa automate` reads it. Nothing is saved: the page offers the paste as a file and the command
  that generates, runs and reviews the spec on your own machine. Below the box, the cases
  `aiqa automate` has read on this machine show where each stands (read, mapped, written, running,
  reviewed), updating live while one is going (`/automate/events`). Not in the main navigation yet.
- **Chat** (`/chat`): questions answered from the platform's MCP tools, streamed. A change the
  assistant asks for (`quarantine_test`) becomes an approval card; only a `platform-admin` can approve
  it, anyone can refuse it (ADR 0016).
  Under it, **Ask the docs**: one question answered from the platform's knowledge index (ADR 0020),
  each `[n]` linked to its source; the sources alone, with the reason, when no model is available. Off
  unless `RAG_ENABLED=true` and the index exists (`pnpm aiqa rag index`).
- **Admin** (`/admin`, `platform-admin` only): the model in use (from `.env`, key never shown), the
  chat's step and time budget, whether the chat may ask for changes at all, and the quarantined tests.

```bash
pnpm stack:up                 # Keycloak (and the rest of the stack)
pnpm web                      # http://localhost:3200 (3000 is the stack's Grafana), sign in as qa-viewer / dev-only-qa-viewer-password
pnpm test:web                 # end-to-end and accessibility specs (needs Keycloak, not the rest)
```

## Sign-in

The authorization code flow with PKCE against the `aiqa` realm's `web` client
(`infrastructure/docker/keycloak`). The callback exchanges the code with `openid-client`, checks state
and nonce, and keeps the person in an encrypted (JWE, A256GCM), HTTP-only, SameSite=Lax cookie for
eight hours; nothing is stored on the server. The `roles` claim must hold `dashboard-viewer`, or the
person gets the "no access" page. Signing out ends Keycloak's session too.

`src/proxy.ts` sends anyone without a session to sign in, and every page checks the session and the
role again itself (`requireViewer`), so a matcher change cannot expose a page.

## Settings

| Variable                                              | Default                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `APP_URL`                                             | `http://localhost:3200` (redirect URIs use it)                                              |
| `SESSION_SECRET`                                      | required for `next start`; 32+ characters                                                   |
| `AUTH_ISSUER`                                         | `http://localhost:8180/realms/aiqa`                                                         |
| `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET`                | `web`, the realm's published test secret                                                    |
| `AUTH_ROLE`                                           | `dashboard-viewer`                                                                          |
| `AIQA_HISTORY_DIR`, `AIQA_HEAL_DIR`, `AIQA_AGENT_LOG` | the repository's own `.aiqa` folders                                                        |
| `AIQA_RUNS_DIR`                                       | `.aiqa/runs` (orchestrated runs)                                                            |
| `AIQA_K6_SUMMARY`, `AIQA_MUTATION_REPORT`             | the last load and mutation reports (`/release`)                                             |
| `RAG_ENABLED`, `AIQA_RAG_INDEX`                       | `false`, `.aiqa/rag/index.db` (Ask the docs; `RAG_STORE=pgvector` reads `RAG_DATABASE_URL`) |

## Tests

`pnpm test:web` seeds a fixed data set (`tests/fixtures/seed.ts`: 12 runs, 2 heals, 3 agent runs, 2 orchestrated runs, a
three-document keyword-only knowledge index), builds the app and starts it on that data, then:

| Project     | Specs                                                                        | What                                                                                                                                             |
| ----------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sign-in`   | `auth.setup.ts`                                                              | Signs in through Keycloak's own page once; saves the session                                                                                     |
| `auth`      | `auth.spec.ts`                                                               | Return to the page asked for, wrong password, sign-out ends both sessions, no role, open redirect, a changed cookie, an expired sign-in, headers |
| `dashboard` | `dashboard.spec.ts`, `a11y.spec.ts`, `workflows.spec.ts`, `automate.spec.ts` | Exact numbers on every page, run to test drill-down, orchestrated runs, the paste box, axe on every page, keyboard use                           |
| `visual`    | `visual.spec.ts`                                                             | Every page against a saved screenshot (`@visual`, `PW_VISUAL=1` only), on the fixed data set                                                     |

Unit tests for the session cookie and the return-address check are in `tests/session.test.ts`
(`pnpm test:unit`).

### Page screenshots

Screenshots differ between operating systems, so the page baselines are made where they are
checked: in Playwright's Linux image, by CI's `web-visual` job. When there are none yet, or after a
deliberate change, run the CI workflow by hand with `update_web_baselines` ticked, download the
`web-baselines` artifact, unzip it into `tests/e2e/__screenshots__` and commit. Locally
`pnpm --filter @aiqa/web test:visual` checks them (in a Linux container; on Windows they will
differ by a few pixels of font rendering).
