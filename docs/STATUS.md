# Status

Last full run: 30 Nov 2026, every pipeline green on commit `53c3c26` (Jenkins, Azure DevOps and GitHub Actions; see the table below), Windows laptop (Dell Latitude 7420), Node 24.22.3 LTS, Playwright 1.65.1, k6 2.4.0.
Sprints 1 to 8 of the plan, the performance sprint, the Kubernetes and monitoring sprint, the contracts sprint, the security sprint and the learning sprint are built and have run on the laptop. Phase 5: Sprints 9 (agent runtime, Triage agent, MCP server), 10 (Planner, Generator, Healing review), 11 (Flaky hunter, API tester, Test data, Accessibility, Run reporter, and live evals for all nine agents), 12 (the web app's dashboard, Keycloak sign-in, shared components with component tests), 13 (chat over the MCP tools with approvals, admin area, tests for AI features) and 14 (docs site, project templates, the web app in Kubernetes, healing patches and branch) are built and have run. Phase 5 is complete. After it: a nightly cluster workflow, RabbitMQ and gRPC suites, PDF reports, k6 over OpenTelemetry, three engines in the cluster, and the agents measured on `qwen3:8b`. Then a capability audit against an enterprise Playwright checklist, and a sprint that closed 40 of its gaps. Then three mobile sprints (M1 to M3): native Android apps through Appium in Playwright Test, on the laptop and in all three CI systems. M3 is signed off: one green run in each CI system on 30 Nov. What the CI runs taught is collected in [`ci-lessons.md`](ci-lessons.md).

## Test case to automation: from 0 to 15 of 20 (Phase 11, 28 Dec)

Agents nightly 32 had 0 of 20 cases ready. Every prompt was longer than Ollama's window of 4,096
tokens. Ollama kept the last 2,050 and reported no error, so the model never saw its task.

| Run on the laptop (`qwen2.5-coder:7b`, judge `qwen3:8b`)           | Ready to approve |
| ------------------------------------------------------------------ | ---------------- |
| Nightly 32, whole files in the prompt (7 of 20 cases started)      | 0 of 20          |
| Code writes the frame, the model the steps, a prompt that fits     | 12 of 20         |
| The example uses page objects, and code repairs what is mechanical | 15 of 20         |

- **The gate stayed at 15** and the checks became stricter. A step must do its action and check its own
  values. Before that, a "cheapest first" spec passed that would also pass with the sorting broken.
- **A new spec is corrected once before a bug is reported.** Three of three "product bugs" in the
  first runs were the spec's own mistakes.
- **Read 15 with care.** The fixes were found on these same 20 cases, and 15 is exactly the gate. A new
  set of cases would show how well they carry over, and a run can fall below the gate.
- **A second full run also gave 15**, with one case gained and one lost.
- **The three checkout cases then passed** (29 Dec), each for its own reason. SD-E09 clicked Continue again
  after `fillCustomer` had. SD-E10 did the whole order in step 1. C202 made each click one step early, and
  could pass that way. Code now drops the repeated click and moves an early one to the step that names it.
- **That run gave 15 with the network down for four cases.** Three of them had been ready before, and were
  ready again when run alone. So 18 of 20 have been ready on this code, though not in one run.
- **Ollama calls ended after five minutes**, whatever `AGENT_TIMEOUT_MS` said, because Node's fetch gives up
  then. `patientFetch` waits as long as the setting says.
- **Time:** 2.8 minutes a case on a free laptop, 5 to 7 while someone works on it. The weekly stage now
  has 170 minutes.

## The docs search, measured on the index people use (Phase 11, 24 Dec)

Recall@5 on keywords had slipped to 75 %, exactly on its CI floor, as the documents grew. A second
set of 36 questions was written from page and test titles before any of them was searched.

| Search (keywords alone, 800 characters a passage)   | Golden set (40) | Held-out set (36) |
| --------------------------------------------------- | --------------- | ----------------- |
| In-memory store, whole words only: what CI measured | 75 %            | 69.4 %            |
| SQLite, the index that people search                | 75 %            | 75 %              |
| Record lookups first                                | 80 %            | 77.8 %            |
| One passage per file as well: now the default       | 80 %            | 83.3 %            |

- **The eval measured a stand-in.** SQLite also matches word endings ("test" finds "tests"), and the
  in-memory store does not. `rag:eval` now builds a SQLite index by default.
- **Keywords only.** With vectors the two changes are unmeasured, so hybrid search is as it was.
  `rag ask` is as it was too, since an answer may need two parts of one page.
- **Tried and dropped:** words from the file path, synonym rewriting, and leaving out the portfolio
  pages. Passages of 1,500 characters helped the golden set (80 %) and hurt the held-out one (72.2 %).
- **Read 83.3 % with care.** One passage per file was chosen because the held-out set rose with it, and
  the golden set did not move. So that figure is not a fully unseen result.
- **Both sets are small.** One question is about 2.5 points. CI fails under 75 % on either set, and
  nobody tunes on the held-out one.

## The generator on `qwen3:8b`, thinking off (Phase 12, 24 Dec)

`aiqa agents eval generator` with `AGENT_THINK=false`: one scenario, and its spec must pass three runs.

| Model              | Runs | Result                              | Minutes     |
| ------------------ | ---- | ----------------------------------- | ----------- |
| `qwen3:8b`, before | 2    | failed twice, on the same line      | 6.2 and 5.3 |
| `qwen3:8b`, after  | 2    | passed twice, on the second attempt | 5.1 and 5.2 |
| `qwen2.5-coder:7b` | 1    | passed on the first attempt         | 2.9         |

- **The sign-in fix holds:** every `qwen3:8b` spec now signs in first. It skipped that on 23 November.
- **What failed instead:** `toHaveText` on the sort dropdown. The text of a `<select>` is every option.
- **The fix:** the generator's check now says so above the error and names `toHaveValue`
  (`failureAdvice`). The model needs its second attempt to use it.
- **Decision:** `qwen2.5-coder:7b` stays the generator's model, as it is faster and right first time.

## The fast judge, measured on the laptop (Phase 12, 23 Dec)

`aiqa agents judge all --fast` ran once over all six rubrics: `qwen2.5-coder:7b` judged by `qwen3:8b`
with thinking off.

- **Trust holds:** the judge told the good sample from the poor one on 6 of 6 rubrics.
- **Time does not:** 56.8 minutes, against a goal of 20. One judgement took about 50 seconds.
  Eclipse was open for most of the run, so an idle laptop may be somewhat faster.
- **Decision:** the full judge stays the default in the nightly (`JUDGE_FAST` is off).
- **Not tried yet:** a smaller judge model, or fewer cases per rubric.

## Token matrix part 2f: tokens bound to a client certificate (Phase 9, 22 Dec)

The second half of the token matrix's mTLS row (RFC 8705). The realm's `catalog-admin-mtls` client
has no secret: it signs in with the partner-a certificate (`client-x509`) at Keycloak behind the
edge's mutual TLS address, and Keycloak puts the certificate's thumbprint in the token
(`cnf.x5t#S256`). The order service accepts such a token only when the edge reports that same
certificate: sent to the service directly, or through the edge with partner-b's certificate, it is
refused (401, `invalid_token`). Trying it on the laptop found a gap first: Keycloak believes its
certificate header from any caller, so a copy of the public certificate sent to port 8180 got a
bound token without the key. The header's name is now known only to the edge and Keycloak, and a
spec checks that the usual `SSL_CLIENT_CERT` sent directly gets 401. With 2a to 2f the token matrix
is complete. `packages/data-framework/tests/oauth/cert-bound.spec.ts` and 5 new unit tests.

## Token matrix part 2e: DPoP, tokens bound to the client's key (Phase 9, 22 Dec)

The token matrix's DPoP row (RFC 9449). The realm's `catalog-admin-dpop` client gets only
DPoP-bound tokens: Keycloak refuses a token request without a proof (`DPoP proof is missing`) and
puts the key's thumbprint in the token (`cnf.jkt`). The order service accepts such a token only as
`Authorization: DPoP <token>` with a fresh proof: type `dpop+jwt`, signed with the public key in its
header, for this method and URL, made within 60 s, never seen before, carrying the token's hash,
and from the key the token is bound to. Refusals are answered in the DPoP scheme with
`invalid_dpop_proof` and the accepted algorithms. A bound token sent as a plain bearer token is
refused, so a stolen copy is worth nothing; bearer tokens without a binding are unchanged. Tried on
the laptop first against Keycloak 26.7. `packages/data-framework/tests/oauth/dpop.spec.ts` and 14
new unit tests.

## Token matrix part 2d: SAML 2.0 sign-in to the web app (Phase 9, 21 Dec)

The token matrix's SAML row. The web app is a SAML service provider (`aiqa-web-saml`) beside its
OpenID Connect sign-in: `/auth/saml/login` sends an AuthnRequest to Keycloak, and Keycloak posts a
signed response to `/auth/saml/acs` (`apps/web/src/lib/saml.ts`, on `@node-saml/node-saml`, MIT).
The response and the assertion must be signed with the realm key read from Keycloak's SAML
descriptor, for this audience and issuer, in time, and an answer to a request this app sent and this
browser started (its id is kept in a sealed cookie). `apps/web/tests/e2e/saml.spec.ts` signs in as
the viewer (roles from the assertion), and as an account without the role ("no access"); a response
changed on its way back, one handed to another browser, and an old one sent to finish a newer
sign-in are all refused. Signing out of a SAML session ends the app's session only (no single
logout).

## Token matrix part 2c: mutual TLS with client certificates (Phase 9, 21 Dec)

The token matrix's mTLS row. The TLS edge (Caddy) has a second address, 8444, that requires a client
certificate from a partner CA; `infrastructure/docker/mtls/make-certs.sh` makes that dev-only CA and
three client certificates when the stack starts (no private key is committed). The order service's
`GET /partner/mtls/stock/{sku}` takes the certificate's name from the edge, with the edge's secret,
and allows only listed names. `packages/data-framework/tests/partner/mtls.spec.ts` presents the
certificates with Playwright's `clientCertificates`: a listed partner reads stock (200); another
partner from the same CA is refused (403, named); a self-signed certificate fails the handshake with
`unknown ca`, and no certificate with `certificate required`; certificate headers sent to the order
service directly, or through the plain TLS address, count for nothing (401). Tried on the laptop
first against Caddy 2.11.7 and `alpine/openssl:3.5.10`. Certificate-bound access tokens (RFC 8705)
come in a later part, with Keycloak behind the same edge.

## Token matrix part 2a: API keys, signed requests and HTTP Digest (Phase 9, 21 Dec)

The token matrix's API key, signed request and Digest rows, on three partner routes of the order
service (`apps/order-service/src/partner.ts`), with specs in `packages/data-framework/tests/partner`.
Each negative case asserts the exact status, challenge header and body:

- **API keys** (`GET /partner/stock/{sku}`): the key in the `X-API-Key` header, the `api_key` query
  parameter or the `api_key` cookie; refused when sent in two places (400), unknown, or retired (with
  its date); two keys live during a rotation; a quota per key with `RateLimit-*` and 429 with
  `Retry-After`. A key in a query string is scrubbed from log lines.
- **Signed requests** (`PUT /partner/stock/{sku}`): HMAC-SHA256 built as AWS Signature Version 4 builds
  it (canonical request, string to sign, a key derived per day). Refused: a changed body, another
  path, a wrong secret, an unknown key id, a date more than 300 s off, a reused nonce, and a
  signature that leaves the nonce unsigned. The signature is checked before the nonce is recorded,
  so a forger cannot use up a partner's nonces.
- **HTTP Digest** (`GET /partner/legacy/stock/{sku}`, RFC 7616): SHA-256 and `qop=auth` only, a
  signed and dated nonce (stale after 300 s, so the client retries without asking again), a nonce
  count that must go up, and the same answer for a wrong password as for an unknown user.

The spec side signs and answers from the specifications in `packages/data-framework/src/partner.ts`,
not from the service's code. 28 unit tests cover every branch with a fixed clock. Still to come in
the matrix: certificate-bound tokens, SAML and DPoP (2b, the session cookie, and 2c, mTLS, are above).

## OAuth 2.0 and OpenID Connect at the API level (Phase 9, 14 Dec)

The token matrix's OAuth and OIDC rows, as specs in `packages/data-framework/tests/oauth` against the
stack's Keycloak, each negative case asserting Keycloak's or the service's exact status and body:

- Authorization code with PKCE at the API level (`cli-pkce`, a public client with a loopback
  redirect): sign-in through Keycloak's forms without a browser, then the token changes a product.
  Refused: the wrong verifier, no verifier, a code used twice, a request without a challenge or with
  `plain`. The password grant is refused for every client, and the spec says why it is not used.
- The device authorization grant: polling while pending, the token once approved, `access_denied`
  when the person says no.
- Token exchange (Keycloak's standard V2): a person's token traded for one for the order service;
  refused for an audience the exchanger may not ask for, a token not given to the exchanger, and a
  client without exchange.
- Introspection and revocation; and, pinned as a known choice, the order service accepting a revoked
  access token until it expires (it checks signatures, not introspection).
- OIDC: the ID token checked (signature, issuer, audience, nonce, at_hash), userinfo, logout ending
  the session, and RP-initiated logout refusing an unregistered redirect.
- Bearer JWTs signed the wrong way: HS256, ES256, an unpublished key id, and the realm's key id on
  another key's signature, each refused with its own reason.

Found on the way: Keycloak 26 calls client-credentials tokens inactive on introspection (no session);
and two first-time consents at once for the same person and client leave duplicate rows, after which
every approval fails with a 500. The editor's device consent is therefore imported with the realm.
Laptop: `tests/oauth` 31 of 31, twice.

## The order service's own GraphQL API (Phase 9, 14 Dec)

`POST /graphql` and WebSocket `/graphql` (graphql-transport-ws), beside REST and through the same
functions: `placeOrder` and `setStock` mutations, the `orderStatus` subscription, depth (6) and cost
(1000) limits checked before anything runs (introspection included), automatic persisted queries,
and `Product.stock` visible to `catalog-admin` only, with `FORBIDDEN` at that field for anyone else.
The SDL is at `GET /graphql/schema`. 11 unit tests (`apps/order-service/tests/graphql.test.ts`) and
`packages/data-framework/tests/graphql/order-graphql.spec.ts` against the running stack, which places
an order by mutation and follows it by subscription to its confirmation. Laptop: the GraphQL spec
8 of 8 twice, the whole data suite 154 passed, 4 skipped.

## Chaos in kind: pods killed and network faults, the steady state checked (Phase 9, 14 Dec)

`pnpm k8s:chaos` breaks the Kubernetes stack while 300 orders arrive, then checks that every order
taken was confirmed exactly once, that stock adds up, and that the service answers again within two
minutes. Network faults are `tc netem` from an ephemeral debug container, so no chaos operator is
installed. The nightly Kubernetes workflow runs it.

The first run found a real loss: with the Kafka broker's pod killed, 7 of 300 orders were never
decided, because the broker kept its log inside the pod. Kafka now keeps it on a volume, and the
same experiment loses nothing. It also showed that a request which times out while Kafka is down
can still be taken once Kafka returns, so the check now asks about every order sent, not only the
ones whose client heard back.

Laptop (kind on Docker Desktop): two runs after the fix, the order-service pod killed (300 of 300
confirmed, stock 0) and Kafka killed (300 of 300 confirmed, stock 0, in the second run; in the first,
5 clients gave up after Kafka was down for 85 seconds, and 3 of their orders had been taken). The
network delay and loss experiments are skipped there: WSL2's kernel has no netem. They run on Linux.

## Synthetic monitoring of our own stack (Phase 9, 14 Dec)

`scripts/synthetic-stack.mjs` walks a customer's path through the running stack (the service ready, a
token, the probe product stocked, an order accepted and confirmed within 30 seconds, the web app up),
times each step and pushes the result to the Pushgateway. In the Kubernetes stack a CronJob runs it
every 15 minutes. Prometheus's rules, shared by both stacks, fire `SyntheticProbeFailing` on a failed
run and `SyntheticProbeSilent` when nothing has reported for 40 minutes. The existing storefront
probe (`synthetic.yml`, against SauceDemo) stays as it is.

Laptop, Docker stack: the probe passed every step, the rules loaded healthy, a run against an
unreachable service set `SyntheticProbeFailing` firing, and the next good run cleared it.

## What was run, and the result

| Check                                                                    | Where                                     | Result                                                                                                                                                                                         |
| ------------------------------------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type-check (`pnpm typecheck`)                                            | Windows laptop and Linux workspace        | Clean                                                                                                                                                                                          |
| Lint (`pnpm lint`)                                                       | Windows laptop and Linux workspace        | 0 errors, 0 warnings                                                                                                                                                                           |
| Unit tests (`pnpm test:unit`)                                            | Linux workspace, Node 22                  | 132 passed                                                                                                                                                                                     |
| Unit tests (`pnpm test:unit`)                                            | Windows laptop, Node 24.22                | 135 passed, none skipped (the six SQLite store contracts now run; they skipped on Node 23.3)                                                                                                   |
| API specs (`pnpm test:api`)                                              | Windows laptop, live APIs                 | 18 passed, twice, both recorded in the run history                                                                                                                                             |
| UI specs (`pnpm test:ui`)                                                | Windows laptop, live sites                | 143 tests: 141 passed, 2 skipped on purpose (19 Nov); 1 Firefox flake on 15 Nov                                                                                                                |
| Live model tests (`pnpm test:ai`)                                        | Windows laptop, `qwen2.5-coder:7b`        | 4 passed: failure analysis, bug report, locator generation, test data                                                                                                                          |
| Generated-data API spec with `AI_ENABLED=true`                           | Windows laptop, live API                  | Passed; the booking was written by the model, accepted and read back unchanged                                                                                                                 |
| Data suites (`pnpm test:data`) against the Docker stack                  | Windows laptop, Docker Desktop            | 24 passed after one fix (metrics exporter bound to localhost)                                                                                                                                  |
| One command (`pnpm stack:test`): build, start, test in a container, stop | Windows laptop, Docker Desktop            | 24 passed, exit code 0                                                                                                                                                                         |
| Prometheus and Grafana                                                   | Windows laptop, Docker Desktop            | Target up; counters matched the run (2 confirmed, 2 rejected, 4 dead-lettered, 1 duplicate); dashboard checked by eye                                                                          |
| `aiqa new page --url` generator                                          | Windows laptop, live SauceDemo login page | Page object (5 role locators) and spec written; the generated spec passed. Files removed after the check                                                                                       |
| Run-history dashboard                                                    | Windows laptop                            | Built from the three recorded runs, branch and commit captured; checked by eye                                                                                                                 |
| Smoke in Chrome and Edge                                                 | Windows laptop                            | 4 passed in each                                                                                                                                                                               |
| Lighthouse audit (`pnpm test:lighthouse`)                                | Windows laptop                            | Passed against the score floors                                                                                                                                                                |
| Linux visual baseline (Docker `snapshots`)                               | Windows laptop, Docker Desktop            | Created `login-form-chromium-linux.png`                                                                                                                                                        |
| GitHub Actions                                                           | GitHub                                    | Run #38 (20 Nov) green in every job: unit, API, 3 UI shards, Chrome and Edge, Lighthouse, visual, browser performance, k6, data suites                                                         |
| Jenkins #53, every stage (`LOAD_PROFILE=stress`, `RUN_MOBILE`)           | Windows laptop, Jenkins service           | Green in 28.8 min (30 Nov, `53c3c26`): 18 API, 208 UI (6 skipped on purpose), 9 perf, 69 data, k6 stress (14,633 orders, all confirmed), 72 Android in 13.3 min                                |
| Azure DevOps, every stage (`stress`, `runMobile`)                        | Windows laptop, self-hosted agent         | Green (30 Nov, `53c3c26`): 18 API, 208 UI, 9 perf, 69 data, k6 stress, 72 Android, all 100% in the run history                                                                                 |
| GitHub Actions, every workflow                                           | GitHub                                    | Green (30 Nov, `53c3c26`): CI #105, Mobile (fake driver) #21, Android #9 (70 of 70 on a Linux emulator, the two visual tests left out by design; 12 min), Kubernetes #11 to #13, Docs site #22 |

On 15 Nov the Firefox checkout journey timed out on the Finish click during the full
four-worker run. The same spec then passed three times in a row on its own, so it is recorded as a
load-related flake on this laptop, not fixed. On 19 Nov it passed in the full run. CI retries failed tests twice; local runs do not retry.

The two skips are deliberate: the `test.fixme` demo, and the model tie-break spec, which skips unless
`AI_ENABLED=true`. That spec covers the fifth AI task and passed with the model on 13 Nov.

## Gates from the plan

| Gate                                   | State                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1. Smoke run green in three browsers   | Passed, plus two mobile device profiles and real Chrome and Edge                                  |
| 2. Every matrix row has a passing spec | Passed for every row in `coverage-matrix.md`; what is deferred or impossible is listed there      |
| 3. Seeded breakages healed or refused  | Passed with rules (local pages, live dynamic-id page) and with a local model (`qwen2.5-coder:7b`) |

## Database depth: migrations up and down, test data subsetting and reset, component tests on Postgres (Phase 9, 14 Dec)

The order service's schema is now two numbered migrations with downs (orders, lines and products;
then the outbox), applied in one transaction under an advisory lock and recorded in
`schema_migrations`; a spec runs them up and down against the stack's Postgres in scratch schemas
(round trips to the same shape, data kept when a later step goes down, a failing step leaving nothing
behind). `src/subset.ts` copies chosen or seed-picked customers with all their orders, lines and
products into a schema of their own, checks its integrity, freezes a baseline and resets to it
between tests. The order flow also runs as a component on a real Postgres in a Testcontainers
container, where two orders racing for the last item show the real row locks at work.

On the laptop: the four Postgres component tests passed; the stack's existing database recorded
migrations 1 and 2 in `schema_migrations` on upgrade; two full data runs, 144 passed and 4 skipped in
the second, and the first's one failure the WireMock receiver test whose 503 #78 scopes to its own
order. The concurrency spec's sixty simultaneous orders had broken the latency gate (1.2 to 1.7 s each):
they queue behind each other, so that test now checks their schema and only reports their latency.

## Refresh-token rotation, on for a few tests only (Phase 9, 14 Dec)

Keycloak switches rotation ("Revoke Refresh Token") for the whole realm, so it stays off for every
suite, and `pnpm test:rotation` turns it on for one run: the data suites' `rotation` project, then the
web app's sign-in suite, then the realm's settings back as they were, whatever happened. Each refresh
hands out a new refresh token; a token used twice is refused ("Maximum allowed refresh token reuse
exceeded") and Keycloak ends the session, so the newer token dies too; an access token already handed
out keeps working at the order service until it expires, because the service checks JWTs itself.
Laptop: 3 of 3 rotation specs and 10 of 10 web sign-in tests with rotation on, settings restored; the
rotation specs skip when it is off.

## Time in the browser, under Playwright's clock (Phase 9, 14 Dec)

The web app now warns in a session's last 10 minutes and says when it has ended, with a link to sign
in again and come back, and the KPIs page shows the next nightly CI run in the viewer's own time zone
with a countdown. Both read the browser's clock, so `apps/web/tests/e2e/clock.spec.ts` drives them
with `page.clock`: eight hours in milliseconds, the countdown moving and rolling to the next day, the
run at 07:00 in Kolkata, and the same 01:30 UTC run at 01:30 GMT before the change to British Summer
Time and 02:30 BST after it. Nothing shows for most of a session, so the page screenshots are
unchanged. Laptop: the web suite's sign-in, dashboard (with the clock spec) and auth projects, 42 of
42, twice.

## OWASP authorisation matrix, injection, CORS; an error traced to its log, metric and trace (Phase 9, 14 Dec)

Webhooks now belong to the client that registered them (object-level authorisation): another catalog
admin cannot remove one and cannot tell it exists. New specs: the authorisation matrix (every
operation as four kinds of caller, compared at once), injection payloads in path, query, body and
headers, and CORS preflights. Orders stay readable by anyone holding the id, as a recorded decision.
Loki and Grafana Alloy join the stack (container logs, queryable by request id), the service counts
HTTP answers by route and status class, and a faults spec cuts Postgres and follows the failed
request to its log line in Loki, its 5xx in the metric and its error span in Jaeger.

## Every API answer checked in the functional suites, a token manager, webhook ordering (Phase 9, 13 Dec)

The data suites now check every answer `service` and `catalogAdmin` get, without the test asking:
the status and body against the service's OpenAPI document (built from its zod schemas), and the
time against the endpoint's latency objective, the same table the k6 profiles gate on. A call slower
than four times its objective fails the test; every call's verdict is attached as `api-checks.json`.
The first full run with it on found one class of violation, in the checker itself (methods the
document does not list were checked); after that fix, three full runs passed, 118 of 118. A token
manager fixture fetches one Keycloak token per client per worker, refreshes it before it expires,
reads secrets from the environment, and never prints a credential. A webhook spec shows a retried
event arriving after a later one, and that the body's event time puts them back in order.

## Phase 13, portfolio and proof: P0 to P4 on `main`, the release waits (21 Dec)

The plan is [portfolio-plan.md](portfolio-plan.md): the roadmap's last numbered phase, in six sprints.
P0 to P4 ran beside Phase 11's and Phase 12's open laptop gates and change nothing they measure.

| Sprint | What                                                                                                                                                       | Pull requests |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| P0     | The plan, this section and the README's roadmap table                                                                                                      | 182           |
| P1     | Sanitised sample outputs in `docs/samples/` with their check in CI; the demo GIF made again from real commands                                             | 186, 187      |
| P2     | The live demo at `/demo/` on the docs site: the web app's pages from the fixture set, no sign-in, no scripts                                               | 188           |
| P3     | Mermaid drawn on the docs site, every diagram parsed in a unit test; the architecture PDF (36 pages) printed in CI and on each release; the case study     | 189, 190, 191 |
| P4     | Drafts in `docs/portfolio/`: five blog posts, a LinkedIn post, a resume section with STAR stories, a video script; guide 17 and the `portfolio` quiz topic | 192           |

Found on the way: Mermaid 13 refused two diagrams that GitHub drew (a semicolon inside a sequence
message, brackets in an unquoted label), and one bad diagram stopped every diagram on its page.
Both are fixed, each diagram is drawn on its own, and `apps/documentation/tests/diagrams.test.ts`
parses all of them.

Left: **P5**, the `v4.0.0` release with the video, live demo and case study linked from the README,
after Phases 11 and 12 close and only on your word to tag. Yours: record the video from
`docs/portfolio/video-script.md`, edit and publish the drafts, and the laptop runs the case study
lists as to be measured. After Phase 13 the roadmap has its learning track and definition of done
left.

## Phase 12, integrations, delivery and enterprise features: built, laptop gates open (21 Dec)

The plan is [integrations-plan.md](integrations-plan.md): the roadmap's Phase 12, three items Phase 11
sent here, and everything from the roadmap's Phases 9 to 11 not built before, in ten sprints. All ten
are on `main`, and `main` passed every check after each sprint. Two pieces of I3 first merged into an
I3 branch instead of `main` and were landed again in I9 (179 and 180). The phase closes only after Phase 11's
laptop gates do, and after its own gate below.

| Sprint | What                                                                                                                                                                   | Pull requests      |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| —      | The plan                                                                                                                                                               | 131                |
| I0     | `@aiqa/integrations`: the tracker interface, settings, the replay server, dry run before any write                                                                     | 132                |
| I1     | Jira Cloud and Azure Boards adapters, results to TestRail, Xray and Zephyr Scale, the bug agent filing in a tracker, story ids as input                                | 134 to 138         |
| I2     | Jira, Confluence and GitHub Wiki in the knowledge index; Jira requirements memory, the pre-commit check, `aiqa jira login`                                             | 139 to 141         |
| I3     | Run notifications to Slack, Teams and e-mail, sent from all three CI systems, the e-mail compared with a Mailpit baseline; `aiqa release check` and `/release`         | 142, 144, 179, 180 |
| I4     | Signed images on GHCR with the SBOM, GitLab CI, a preview namespace per pull request, packages on GitHub Packages with a consumer                                      | 146 to 149         |
| I5     | Several products in one run history, the `aiqa init` wizard, the VS Code extension                                                                                     | 153 to 155         |
| I6     | Test cases from a story, the SQL check, the Jira story generator, the pull request review comment, hosted model providers                                              | 158 to 163         |
| I7     | Hallucination checks, prompt regression, the token and cost dashboard, compare-models, the fast judge, quality trends, the healer comparison, KPI benchmarks           | 164 to 171         |
| I8     | Every agent as an MCP tool, Firefox and WebKit after Chromium, live progress pages, `automate-approve --pr` (off by default), `rag ingest` and `rag query`             | 172 to 176         |
| I9     | Guide 16 and the `integrations` quiz topic, guide 13 extended, ADRs 0022 and 0023, the integrations architecture page, this status, and the two I3 pieces landed again | 177, 178, 179, 180 |

Everything that talks to a vendor is tested against recorded responses (ADR 0022); CI calls no real
service and no model. What is left is on the laptop, with your accounts where one is needed:

- **The roadmap's gate:** one bug filed in Jira from a failing run (`aiqa agents bug --file jira
--send`), one Slack message (`aiqa notify --to slack --send`), one image on GHCR from a version tag,
  and every pipeline green on the closing commit. The pull request review comment runs on every pull
  request already, and the prompt regression's planted drop is caught in the unit tests.
- **Each adapter once against a real account**, so the recordings are known to still match: Jira,
  Azure Boards, TestRail, Xray, Zephyr Scale, Confluence, Teams (open question 3 in the plan).
- **The model runs:** `pwsh scripts/healer-comparison.ps1`; `aiqa agents judge all --fast` is done
  (23 Dec, 56.8 minutes); `aiqa agents compare-models` on two models; the generator with thinking off on
  `qwen3:8b` is done (24 Dec); optionally one call to a hosted model with your own key.
- **The I8 gate:** the MCP inspector lists and runs every agent; one automate request passes in
  Chromium, Firefox and WebKit (`--browsers all`); `/workflows/<id>` fills in while a run goes.

## Phase 11, agentic AI and test case to automation: in progress (13 Dec)

The plan is [agentic-plan.md](agentic-plan.md): the rest of the roadmap's Phase 11 after its RAG half
(built as Phase 10), in seven sprints, A0 to A6. It started beside Phase 10's open laptop gates (the
table below), which it left untouched; they closed on 15 Dec, so the RAG sprint (A5) no longer waits.

## HTTP behaviour: filtering and sorting, If-Match, multipart upload, the 202 pattern (Phase 9, 13 Dec)

The order service now filters and sorts a customer's orders (unknown parameters refused by name; a
cursor runs one way only; Duet's query-plan test now also checks oldest-first and a status filter read
the index with no sort step), locks products optimistically (`ETag` on `GET /products/{sku}`,
`If-Match` and `If-None-Match: *` on `PUT`, with the row locked while the check runs), takes a CSV of
products as multipart/form-data, and does the 202 pattern fully (`Location` to a status resource that
answers pending with `Retry-After`, then `303` to the order). All of it is in the OpenAPI document. The
oldest-first spec found a bug in the paging Duet built: cursors kept `created_at` to the millisecond
while Postgres keeps microseconds, so newest-first paging skipped orders stored in the same
millisecond as a page's last one, and oldest-first returned that last order forever. Cursors now keep
the microseconds; a spec pages three orders microseconds apart both ways. Laptop: 127 of 127, twice,
retries off.
Sprint A0 (guardrails, prompt versions, hand-off contracts, the story parser, the SauceDemo Escape fix)
is on `main`.

Sprint A1 (agent runtime patterns) is built. On `main`: workflow runs (plans of typed steps, a
checkpoint after every step, resume, re-planning, approval per risky step with its evidence), the
critic with one retry, the supervisor with sub-agents in a shared budget, `gen_ai.*` tracing to
`.aiqa/agents/spans.jsonl` and an OTLP endpoint, and the read-only agents (`diagnose_flaky`,
`parse_story`) as MCP tools, `aiqa agents workflow` with `--resume` and `--list` on the command
line, and a trace per workflow run with a span per step. The first half of A1's gate (a run stopped
after step two resumes with the same result) passes in the unit tests. The second half, the run's
trace in Tempo through `pnpm stack:test`, needs the laptop.

Sprint A2 (four new agents) is on `main`, one pull request each: the Requirement agent (#91), the
Execution agent (#92, `aiqa agents execute` runs only the tests a change touches), the Bug agent (#93,
`aiqa agents bug` writes a Markdown bug report for each failure triage calls a product bug) and the
Release agent (#94, `aiqa agents release` turns the gate results into a go or no-go note; shipping
stays a person's decision). Each has a rules-only path, a versioned prompt, an output contract and an
eval set. The gate's model half (`pnpm aiqa agents eval <agent>` and `pnpm aiqa agents judge <agent>`
with Ollama) needs the laptop.

Sprint A3 (one orchestrated run) is on `main`, in two pull requests. #98 adds `pnpm aiqa orchestrate
--story <file>`: one run takes a story through nine steps (requirement, plan, generate, execute,
triage, bug, heal, report, release), each a step of the A1 workflow engine, so it checkpoints after
every step, resumes with `--resume`, and asks a person before the two steps that write or run specs
(`--approve generate execute` agrees up front). Each step's output is checked with zod, logged to
`.aiqa/runs/<id>/steps.jsonl`, and leaves its evidence beside it (requirement, plan, bug reports, run
report, release note). Heals are only proposed, and the release note is a go or no-go for a person to
act on. #99 adds `/workflows` to the web app: the list of runs, and each run's steps with where they
stand and the evidence the steps wrote. The gate's offline half (one story from requirement to
release note in a single run, every step logged) passes in the unit tests with scripted runs; the
same run against a real browser, and the generate step with Ollama, need the laptop
(`pnpm aiqa orchestrate --story docs/examples/sort-products.feature`).

Sprint A4 (test case to automation) is built on `main` up to approval: the reader (#113: plain steps,
Gherkin, CSV, Excel, TestRail and Xray), the mapper and generator (#114), the run and fix loop in
Chromium (#115), and the review score, evidence pack and `aiqa automate-approve` (#116). Three more
pieces are in their own pull requests: the paste box in the web app (`/automate`), the kit prompt
`testcase-to-automation`, and the eval of 20 labelled test cases (`aiqa agents eval automate`, a new
stage in the Jenkins nightly). CI checks offline that each case reads as its label says. The gate,
15 of the 20 ready to approve with no hand edits on the laptop's model, needs the laptop
(`pnpm aiqa agents eval automate --record`).

## Event and proto compatibility, and a snapshot lint (Phase 9, 13 Dec)

The pull-request check that already compared the OpenAPI document with the base branch now does the
same for the events and the gRPC contract. `pnpm contract:openapi asyncapi-breaking` compares the
AsyncAPI payloads by who reads them: backward compatible for what the service receives, forward
compatible for what it sends, both for `orders.placed`, which it does both with.
`pnpm contract:openapi proto-breaking` runs `buf breaking` with the `WIRE_JSON` rules
(`apps/order-service/proto/buf.yaml`). The label `breaking-change` lets an agreed break through, as
for OpenAPI. `pnpm snapshots:check` fails on a snapshot file over 20 KB, an entry over 150 lines, or a
UUID, timestamp or JWT left in it. On a pull request, a changed snapshot also needs the label
`snapshots-reviewed`.

## The order service pays, and announces through an outbox (Phase 9, 13 Dec)

The order service now authorises each order's total with a payment gateway before reserving stock,
and undoes the payment (a void) when an approved order is then rejected: a saga with its
compensation. The gateway call has a timeout, retries with the order id as idempotency key, a circuit
breaker and a bulkhead (`apps/order-service/src/payments.ts`, `resilience.ts`). Every announcement of
a decision (Kafka, RabbitMQ, the void) is an outbox row written in the order's own transaction and
sent by a relay (`outbox.ts`), so a crash between commit and publish loses nothing. In the stack the
gateway is WireMock behind Toxiproxy; the fault specs decline a payment, reset a connection once, and
slow the gateway until the circuit opens (`tests/faults/payment-faults.spec.ts`). Also new: a consumer
lag check (`tests/kafka/consumer-lag.spec.ts`) and WireMock record and replay against our own Keycloak
(`tests/faults/record-replay.spec.ts`).

## Payments module: ISO 8583 and ISO 20022 (Phase 9, 13 Dec)

`packages/payments` closes the last planned row of `docs/testing-types.md`, so the Phase 9 gate
(`AIQA_TESTING_TYPES_STRICT=1`) now passes: every type has a running example. ISO 8583:1987
authorisations (0100, 0110, 0400, 0800) are built, packed with primary and secondary bitmaps,
unpacked and checked field by field; pain.001.001.09 and pacs.008.001.08 are built, read back and
validated against the official XSDs (`xmllint-wasm`, libxml2 as WebAssembly). A property test found
one real bug while it was written: Node's `ascii` decoder drops a byte's top bit, so a corrupted
`0xB0` read back as `0`; the parser now decodes as latin1 and refuses it.

## Phase 10, the RAG pipeline: closed (15 Dec)

Sprints R0 to R4 of the plan are built and green in GitHub's CI: the index, hybrid search, cited
answers, the evals, the agents' retrieve tool, pgvector and "Ask the docs" in the web app. ADR 0020 is
accepted. What closes the phase is measured only where the model runs, on the laptop. R0 to R3 were
measured there on 13 and 14 Dec, and R4's stack run and the Jenkins and Azure DevOps runs on 15 Dec, so
every gate is closed:

| Gate                                                                     | State                                                                                                                                                        |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R0: the laptop's spike table and a pick of embedding model               | Done (13 Dec): `all-minilm` at 800 characters, tables in the R0 section below                                                                                |
| R1: full index under 5 minutes, re-index after one edit under 30 seconds | Passed (14 Dec): 178 s full, 0.49 s after one edit                                                                                                           |
| R2: recall@5 of at least 80 % with the model                             | Passed (14 Dec): 97.5 % (39 of 40), MRR 0.749                                                                                                                |
| R3: no agent worse with retrieval; Triage and the Generator better       | Closed by its own rule (14 Dec): no agent worse, but Triage and the Generator gained nothing, so `RAG_AGENTS` now defaults to the Planner and Healing review |
| R4: pgvector contract in `pnpm stack:test`, all three CI systems green   | Passed (15 Dec): `pnpm stack:test` 195 passed and 4 skipped, the 7 pgvector checks among the passed; Jenkins and Azure DevOps green on the laptop            |
| R4: the docs site builds                                                 | Passed (84 pages, every internal link resolves)                                                                                                              |

## RAG pipeline, Sprint R4: pgvector and Ask the docs (Phase 10, 13 Dec)

The knowledge index gains a pgvector store, for a shared index on Postgres (`RAG_STORE=pgvector`,
`RAG_DATABASE_URL`). It passes the same seven contract checks as the SQLite and in-memory stores and
finds the same passages: keyword search is BM25 in SQL over the same terms. The Docker stack and the
Kubernetes chart gain `rag-db` (Postgres 17 with pgvector), and the data suite runs the contract
against it.

The chat page gains "Ask the docs": a question answered from the index with every `[n]` linked to its
source, the sources alone with the reason when no model is available, and a toggle that leaves
untrusted sources out. Phase 10 adds learning guide 14 ("RAG for testers"), `docs/architecture/rag.md`,
25 interview questions under a new quiz topic (`pnpm aiqa quiz --topic rag`) and a testing-types row.

| Check                                  | Where                        | Result                                                                                                                        |
| -------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Store contract on memory and SQLite    | CI                           | 7 checks each in `rag-engine/tests/store.contract.test.ts`                                                                    |
| Store contract on pgvector             | `pnpm stack:test`, k8s data  | 7 checks in `data-framework/tests/postgres/rag-store.spec.ts`, against `rag-db`; passed on the laptop on 15 Dec               |
| Golden set on pgvector, keywords alone | Local Postgres with pgvector | recall@5 0.85 (34 of 40), MRR 0.615, the same as SQLite (`pnpm rag:eval --store pgvector`)                                    |
| Ask the docs: route logic              | CI                           | 13 in `apps/web/tests/docs.test.ts`: off reasons, cited answer, unknown citation, no model, untrusted filter, not in the docs |
| Ask the docs: end to end               | CI (`ci.yml#web`)            | 3 in `apps/web/tests/e2e/chat.spec.ts` (requirement WEB-9), on a seeded keyword index with the stub model                     |
| Ask the docs: production build         | Linux workspace              | `next build` passes with the panel and `/api/docs`; the app imports `@aiqa/rag-engine/serve`, not the chunkers                |

## RAG pipeline, Sprint R3: the agents search the index (Phase 10, 13 Dec)

Triage, the Generator, the Planner and Healing review gain a `retrieve` tool over the knowledge index,
within their tool budgets, each searching only the sources that help it. It is off unless
`RAG_ENABLED=true` and the index exists; `RAG_AGENTS` picks the agents (default `planner,healing-review`
since the laptop A/B, below). The MCP
server's `knowledge_search` follows the same switch. `aiqa agents eval all --ab` runs the four agents
with and without the tool, records both halves side by side, and suggests `RAG_AGENTS`. The Jenkins
nightly does this after `rag index` (parameter `RUN_RAG_AB`). The A/B leaves the run history and
decisions out of the search, since they hold the evals' own results and people's labels.

| Check                                | Where                         | Result                                                                                                                   |
| ------------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Unit tests                           | CI                            | 10 in `ai-agents/tests/retrieve.test.ts`, 6 in `rag-engine/tests/retriever.test.ts`, 12 in `cli/tests/retrieval.test.ts` |
| Prompt snapshot of the retrieve hint | CI                            | `retrieve.system.txt`                                                                                                    |
| A/B, with and without (`--ab`)       | Windows laptop, Ollama on CPU | Run cdfcd97f, 14 Dec, table below; Jenkins nightly not run yet                                                           |

Gate to close R3: no agent scores lower with the tool, and Triage and the Generator each gain on at
least one measure, or the tool stays off for that agent (`RAG_AGENTS` lists only the agents that pass).

| Agent          | Without the tool      | With it               | Verdict      |
| -------------- | --------------------- | --------------------- | ------------ |
| Triage         | 31 of 33 (94 %)       | 31 of 33              | off: no gain |
| Generator      | 1 of 1, in 2 attempts | 1 of 1, in 2 attempts | off: no gain |
| Planner        | 2 of 2                | 2 of 2                | keep         |
| Healing review | 3 of 3                | 3 of 3                | keep         |

No agent scored lower, and neither Triage nor the Generator gained, so by the gate's own rule the tool
is off for those two: `RAG_AGENTS` now defaults to `planner,healing-review`, the run's suggestion. The
index helps no agent measurably yet; Triage's two misses (`target-closed`, `html-instead-of-json`) are
answered by the model with or without it. The same run's exit code 1 came from the API tester
(31 of 39, 79 %, goal 80 %), which does not use the index; its prompt fix is PR #89.

## RAG pipeline, Sprint R2: search, ask and the retrieval eval (Phase 10, 13 Dec)

`pnpm aiqa rag search` merges BM25 and vector results by reciprocal rank fusion and falls back to
keywords, saying why, when the index has no vectors or another model's. `pnpm aiqa rag ask` has the
local model answer from numbered, trust-labelled sources and checks every `[n]` citation; an answer that
cites nothing or a source it was not given is replaced by the sources. The MCP server gains
`knowledge_search`. `pnpm rag:eval` scores 40 golden questions (`packages/rag-engine/eval/golden.jsonl`).
A best match under `RAG_MIN_SIMILARITY` (0.3) gives "not in the docs" without asking the model, and
`rag eval --answers --judge` scores the answers too, nightly in Jenkins (stage "RAG evals").

| Check                                              | Where                           | Result                                                                                                                                         |
| -------------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests, incl. prompt-injection ones            | CI                              | 18 in `retrieval.test.ts`, 9 in `answer-eval.test.ts`, 7 more in `cli/tests/rag.test.ts`, 2 more in `mcp-server/tests/server.test.ts`          |
| Retrieval eval, keywords alone                     | CI and Linux workspace          | recall@5 85 % (34 of 40), MRR 0.615; exact names 100 %, meaning 76 %, code 67 %, records 33 %; CI floor 75 %                                   |
| Retrieval eval, `all-minilm` at 800 characters     | Windows laptop, Ollama on CPU   | recall@5 97.5 % (39 of 40), MRR 0.749 (`rag eval --record`, run bafebb63); exact names 17 of 17, meaning 17 of 17, code 3 of 3, records 2 of 3 |
| `rag ask` answers with valid citations             | Windows laptop, Ollama on CPU   | Not run yet: `AI_ENABLED=true`, then try the questions in the README                                                                           |
| Answer eval, judged (`rag eval --answers --judge`) | Windows laptop, Jenkins nightly | Not run yet: the "RAG evals" stage records it as suite "rag"                                                                                   |

The six keyword misses are all questions asked by meaning ("Which job runs only once a week?"); they are
what the vectors are for. Gate to close R2: recall@5 of at least 80 % with the model on the laptop.
Passed on 14 Dec: the vectors found five of the six, and the one question still missed is "Which job
runs only once a week?" (`weekly-job`), whose top three were STATUS.md, a domain summary record and
the scheduled-job extractor skill.

## RAG pipeline, Sprint R1: ingest and index (Phase 10, 12 Dec)

New package `@aiqa/rag-engine` with sources (an allow-list of folders plus interview, run-history and
decision records), Markdown, TypeScript and JSONL chunkers, Ollama, fake and keyword-only embedders, and
one `VectorStore` interface on SQLite (FTS5 and vectors in one file, `.aiqa/rag/index.db`) and memory.
`pnpm aiqa rag index` builds or refreshes the index and `pnpm aiqa rag status` lists what is out of date.

| Check                                                   | Where                         | Result                                                                                                                |
| ------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Unit and store contract tests                           | CI                            | 54 tests in `packages/rag-engine/tests`, 7 in `packages/cli/tests/rag.test.ts`                                        |
| Full index, fake embedder                               | Linux workspace, Node 22.23   | 459 documents, 1,542 chunks in about 1 s of indexing (3 s with start-up)                                              |
| Re-index after editing one doc                          | Linux workspace, Node 22.23   | 1 document changed, 458 skipped, 0.01 s                                                                               |
| Full index and re-index, `all-minilm` at 800 characters | Windows laptop, Ollama on CPU | 560 documents, 2,113 chunks in 178.1 s (`rag index --rebuild`); after one edit, 2 chunks embedded, 172 reused, 0.49 s |

Gate to close R1: the tests green in CI, a full index on the laptop under 5 minutes and a re-index after
one edit under 30 seconds.

## RAG pipeline, Sprint R0: the spike (Phase 10, 12 Dec)

Phase 10 adds a local retrieval pipeline (ADR 0020). R0 measures before anything is built:
`pnpm rag:spike` indexes the docs, ADRs, ai-kit and domain records (215 files) with each embedding model,
times it, and scores recall@5 on 14 questions whose answer file is known (`scripts/rag/spike-questions.json`)
for keyword search alone, vectors alone and both merged. `--chunk-sizes 800,1500,2500` repeats the first
model at each size. The result goes to `reports/rag-spike/result.md`; paste its table below.

| Check                                  | Where                         | Result                                                                                                                 |
| -------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `node:sqlite` has FTS5 and `bm25()`    | Linux workspace, Node 22.23   | Yes                                                                                                                    |
| Keyword-only (BM25) recall@5, no model | Linux workspace, Node 22.23   | 13 of 14 (93 %) at 800, 1500 and 2500 characters (1,332, 1,094 and 986 chunks); the miss is the leaked-secret question |
| `node:sqlite` has FTS5 on the laptop   | Windows laptop, Node 24.24    | Yes; keyword-only recall@5 13 of 14 (93 %) there too                                                                   |
| Embedding models, time and recall      | Windows laptop, Ollama on CPU | Run 13 Dec: the two tables below. `all-minilm` chosen                                                                  |

Laptop, 13 Dec (Windows, Node 24.24, Ollama on the CPU, 219 files, 14 questions). The models at
1,500 characters, `RAG_SPIKE_MODELS=nomic-embed-text,all-minilm pnpm rag:spike`:

| Model            | Chunk size | Chunks | Dims | Index time | Chunks/s | Query embed | Vector recall@5 | Hybrid recall@5 |
| ---------------- | ---------- | ------ | ---- | ---------- | -------- | ----------- | --------------- | --------------- |
| nomic-embed-text | 1500       | 1160   | 768  | 637.8 s    | 1.8      | 108 ms      | 100 %           | 100 %           |
| all-minilm       | 1500       | 1160   | 384  | 70.3 s     | 16.5     | 26 ms       | 100 %           | 100 %           |

The chunk sizes with `all-minilm`, `RAG_SPIKE_MODELS=all-minilm pnpm rag:spike -- --chunk-sizes 800,1500,2500`:

| Model      | Chunk size | Chunks | Dims | Index time | Chunks/s | Query embed | Vector recall@5 | Hybrid recall@5 |
| ---------- | ---------- | ------ | ---- | ---------- | -------- | ----------- | --------------- | --------------- |
| all-minilm | 800        | 1426   | 384  | 102.3 s    | 13.9     | 232 ms      | 100 %           | 100 %           |
| all-minilm | 1500       | 1160   | 384  | 116.5 s    | 10       | 157 ms      | 100 %           | 100 %           |
| all-minilm | 2500       | 1039   | 384  | 87.2 s     | 11.9     | 122 ms      | 100 %           | 100 %           |

`qwen3-embedding:0.6b` was not measured: it is larger than `nomic-embed-text`, which already needs over
ten minutes here, and the first full run (three models, three sizes) was stopped after hours.

R0 is closed. The default is `all-minilm` at 800 characters. Recall is the same for both models and every
size, so the pick is on time: `nomic-embed-text` misses R1's five-minute full index on this CPU and
`all-minilm` makes it with room to spare. 800 characters because `all-minilm` reads at most 256 tokens
(about 1,000 characters) and cuts the rest, so at 800 the whole chunk is in its vector. Two runs of the
same 1,500 setting took 70 s and 116 s, so the index times are only a rough guide.

## UI and UX in depth, step 1 (Phase 7, 7 Dec)

Done and run on the laptop: lint, typecheck, format, unit tests with coverage, `aiqa trace --strict`, ai-kit check, docs build, and 32 of 32 browser specs (journeys, smoke, patterns, matchers) in Chromium with `AIQA_ENFORCE_TIME_BUDGET=1`.

| Item                     | What there is now                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| eslint-plugin-playwright | 11 rules as errors; every raw locator left has a disable comment with its reason                                    |
| Tag taxonomy             | level, team and kind tags in `@aiqa/shared`; requirement ids in `requirements.json`; `aiqa trace`: 11 of 11 covered |
| `@aiqa/expect`           | `toShowToast`, `toHaveTableRow`, `toBeDownloaded`, `toMatchApiSchema`, `toPassAxe`                                  |
| Fixture architecture     | role fixtures with storage state per role per worker, a time budget, `docs/fixtures.md`                             |
| Pattern decision record  | ADR 0018: page objects, app actions and screenplay, with the same cart task in all three                            |
| Flakiness controls       | changed specs ×3 on PRs, `--fail-on-flaky-tests` and the time budget on `main`                                      |
| Playwright canary        | weekly workflow on Playwright's `next` tag                                                                          |

## UI and UX in depth, steps 2 and 3 (Phase 7, 7 Dec)

| Item                     | What there is now                                                                                                                                                                                                                                                                     | Run                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `@aiqa/ux`               | Checks for any page: four widths, 44 px targets, overlaps, clipped text, contrast in both themes, reduced motion, keyboard (order, visible focus, traps), Escape, reflow, 200% zoom, text spacing, pseudo-locale, right to left, CLS and INP budgets ([ux-testing.md](ux-testing.md)) | 15 unit tests                                             |
| `ux` project, demo sites | SauceDemo (login, products, cart) and TodoMVC; 110 reviewed findings in `ux-known.json`, each with its reason                                                                                                                                                                         | 28 of 28 on the laptop                                    |
| `ux` project, web app    | Every page; the known list is empty, so findings are fixed in the app: targets under 44 px and two grids wider than a 320 px screen, fixed in `styles.css` (under 900 px only)                                                                                                        | to confirm in CI                                          |
| Screenshot baselines     | The web app's pages in Chromium, Firefox and WebKit, in Playwright's Linux image; one folder per engine                                                                                                                                                                               | Firefox and WebKit made by the next CI run                |
| Two people at once       | Four-eyes approval: a viewer sends a chat change to the admins, a different admin decides; three tests, two of them API + UI                                                                                                                                                          | to confirm in CI                                          |
| Electron and extension   | `demo-apps/`: an Electron notes app (main process, preload bridge, menu) and a Manifest V3 extension (content script, popup, settings)                                                                                                                                                | Electron 3 of 3 on the laptop; extension to confirm in CI |
| UX scorecard             | Every `ux` test's findings by surface and area, in Allure and on the KPIs page                                                                                                                                                                                                        | 3 unit tests                                              |
| Trace analysis           | Triage reads a failed attempt's `trace.zip`: the failing action, the steps before it, console errors, failed requests                                                                                                                                                                 | 3 unit tests                                              |

Found on the way: the demo-site run showed five false positives in the checks themselves (a styled control over
its own input, two pixels of rounding, a hidden select's options, todos sharing a name, a menu still sliding in),
and the web app's run a sixth (the table inside a closed `<details>` still has a box); each is fixed and has a test.
The Kubernetes run of 7 Dec found `toBeDownloaded` used `download.path()`, which a remote browser cannot give;
it now uses `saveAs()`.

## Load testing in depth (Phase 6, 7 Dec)

**Built.** Every kind of load test as a profile of one runner (`pnpm perf:load --list`, guide:
[load-testing.md](load-testing.md)): smoke, pr, load, stress, spike, soak, breakpoint, volume,
dependency failure, closed, HTTP/2, gRPC, WebSocket, RabbitMQ and Kafka in Docker; browser load in
the cluster. A workload model (open model, a traffic mix, unique customers from a CSV, tokens fetched
once per virtual user), per-endpoint SLOs with p50 to p99, Apdex and the error budget spent, a robust
statistical comparison with the profile's earlier runs, a Bottleneck board in Grafana (CPU, memory,
event loop, GC, Postgres pool, Kafka lag from kafka-exporter), a CPU flame graph of the service under
load (`--flame`), a capacity note by Little's law (`pnpm perf:capacity`), k6's HTML dashboard in the
report hub, the per-pull-request profile in GitHub Actions, the nightly profiles in Azure DevOps, the
k6 operator for distributed runs (`pnpm k8s:test load <profile> --distributed 3`), and the same
scenario in JMeter, Gatling and Locust (`pnpm perf:compare`).

The order service gained what the profiles needed: `GET /customers/{id}/orders` (keyset pages on an
index, for the million-order volume test), a WebSocket stream `GET /orders/{id}/updates`, retries
instead of exiting while Postgres, MongoDB or Kafka is unreachable, 503 with Retry-After (not 500)
while a dependency is down, runtime metrics for the Bottleneck board, and `POST /debug/cpu-profile`
on the local stack.

**Run on the laptop (7 Dec, Docker stack, one profile after another, each recorded as its own trend).**

| Profile         | Result                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| smoke, pr       | Passed: every endpoint within its SLO, Apdex 0.98 to 1.0, no error budget spent                                                              |
| load            | Passed: ramp to 20 orders/s; end-to-end p95 33 ms                                                                                            |
| stress          | Passed on its gate (no errors, 0 of 10,385 accepted orders lost); see below                                                                  |
| spike           | Passed: within SLO two minutes after a 10x burst                                                                                             |
| closed          | Passed                                                                                                                                       |
| http2           | Passed: every response over HTTP/2 through the TLS edge                                                                                      |
| grpc, ws        | Passed: PlaceOrder and the WatchOrder stream; the WebSocket stream                                                                           |
| rabbitmq        | Passed: notifications on orders.events and receipted publishes, over Web-STOMP                                                               |
| kafka           | Passed: 12,001 orders written to orders.placed, write p95 8 ms, 0 lost                                                                       |
| volume          | Passed: a million orders seeded in 96 s; reads and history pages within SLO                                                                  |
| deps            | Passed: Kafka, then Postgres, stopped 30 s each; 0 of 2,772 accepted orders lost; p95 72 ms after recovery                                   |
| breakpoint      | 150.5 orders/s, the highest rate still within objective; stopped itself at about 159                                                         |
| soak            | Passed: 2 h at 12 orders/s, 263,537 requests, 0 failed, 0 orders lost; p95 drift -2.9%; memory +0.3% over the second half (see below)        |
| browser         | Passed in the cluster: 4 Chromium users, TTFB p75 747 ms, FCP 1.19 s, LCP 1.24 s, CLS 0, INP 48 ms, no failed checks (see below)             |
| load, 3 runners | Passed in the cluster through the k6 operator (chart 4.7.0): end-to-end p95 44 to 80 ms per runner, 3,360 orders, 0 of 8,814 requests failed |

Capacity note from those runs: plan at 105 orders/s (70% of the breakpoint), about 3,160 users at
30 s think time each. The four tools on one scenario (5 orders/s for a minute): POST p95 4 ms (k6),
9 ms (JMeter), 7 ms (Gatling), 25 ms (Locust), no failures in any.

**What the runs found, and what changed.**

- Stress first failed: with the new traffic mix at 150 orders/s, 6% of orders took longer than k6's
  10-second wait. None was lost; stress now gates on correctness (no errors, every accepted order in
  the database) and records the latency.
- While Postgres was stopped, `GET /orders/{id}` answered 500. It now answers 503 with Retry-After.
- The Kafka profile needed its own k6 image: automatic extension resolution does not offer xk6-kafka
  for k6 v2, and xk6-kafka v2 uses librdkafka through cgo, so it is built on Debian
  (`infrastructure/docker/k6/`). xk6-amqp does not build against k6 v2 at all, so RabbitMQ is loaded
  over STOMP.
- Breakpoint ends by aborting (k6 exit 99) by design; the runner records that as its result.
- Browser load first failed its Web Vitals with 10 users: TTFB p75 2.25 s and no errors. Ten
  Chromium instances on the 4-core laptop's one node left the web app no CPU; with 4 users the same
  pages are well inside budget. The peak is now 4 (`BROWSER_USERS` to change it).
- The first distributed run failed twice over. The k6 operator runs k6 through `sh -c`, and the
  arguments held `testid=%!s(int64=...)` (the id printed with `%s`) and Kubernetes' `$(AUTH_TOKEN_URL)`,
  both read by that shell as syntax. Fixed in the TestRun template. The next run then missed only its
  end-to-end p95 (3.3 s, median 41 ms) as the first orders after the cluster started; a single-pod run
  straight after (p95 42 ms) and the distributed run again (p95 44 to 80 ms) passed.
- `pnpm k8s:up` now starts a kind node that Docker Desktop left stopped after a restart.
- The soak first failed its memory gate: RSS grew 22.4%, measured from five minutes in. The
  Prometheus series showed why: RSS rose from 236 to 290 MB in the first 40 minutes while V8 sized
  its heap to the load, then held at 290 to 291 MB for 80 minutes, and heap used fell back to 61 MB
  at the end. That is warm-up, not a leak. The gate now compares the second half of the run, where a
  leak would keep climbing; on this run that is +0.3%.

## Hardening and v1.0.0 (Phase 5, 2 to 6 Dec)

**Built.**

- **Mutation weak spots.** New tests pin the healing scores' weights, the report's lines, the
  store's files and the exact similarity values. `scoring.ts` went from 53% to 96% of mutants
  caught, `report.ts` from 27% to 100%, the whole engine from 77% to **87.3%**. Stryker now breaks
  below 80 (was 70).
- **Flaky quarantine.** `quarantine.json` at the root, written by `aiqa agents flaky --quarantine`
  and `aiqa quarantine add|release|review [--apply]`. The UI projects leave quarantined tests (and
  `@quarantine`) out; `pnpm test:quarantine` runs only them as suite `ui-quarantine`; a non-blocking
  `quarantine` job in GitHub Actions and an unstable-at-worst stage in Jenkins; an Allure category of
  its own; release after 10 green runs in a row.
- **Linux Jenkinsfile deleted.** It had never run; Jenkins runs
  `infrastructure/jenkins/Jenkinsfile.windows`. Docs, CODEOWNERS and the image-tag check updated.
- **Coverage gate.** `pnpm test:coverage` (Vitest, V8): statements 48.7%, branches 47.2%, functions
  51.7%, lines 48.6% against floors of 48/46/51/48; a shields endpoint badge published with the docs
  site.
- **Security scanners** (`security.yml`): CodeQL (TypeScript and Actions, security-extended),
  Semgrep, gitleaks over the full history, dependency review on pull requests, OWASP
  Dependency-Check weekly. Semgrep's errors were fixed or marked one by one (path checks in the CLI
  and the report server, pinned `pnpm` with `--ignore-scripts` in the Dockerfiles, a non-root user
  for the order service). SonarCloud's first analysis (105 vulnerabilities, 16 bugs) led to path
  containment in the CLI, sorts with explicit comparers, memory and storage limits on every
  Kubernetes container and service-account tokens off; what remains is documented in
  `.sonarcloud.properties`.
- **Secrets page** ([secrets.md](secrets.md)): where each CI system keeps them, OIDC for cloud, what
  catches a leak, what to do after one.
- **Releases.** Changesets (one fixed version for every `@aiqa/*` package), `pnpm release:version`
  for versions and changelogs, and a release workflow that builds notes from `CHANGELOG.md` and
  attaches a CycloneDX SBOM. Every feature labelled stable, beta or experimental in
  [features.md](features.md), checked by a test. Version **1.0.0**.
- **The platform's own pyramid** ([testing-pyramid.md](testing-pyramid.md)): file snapshots of
  every system prompt and every project template, a zod contract per agent answer (with a test that
  every model caller has one), and the model adapters tested over real HTTP against a local
  Ollama/OpenAI-compatible server.

**Run in the Linux workspace.** Type-check and lint clean; 616 unit tests passed, 1 skipped, coverage
above every floor; Stryker 87.32% (break 80); `ai-kit:check`, `knowledge:check`, Prettier and the
docs build (every internal link resolves) clean. Semgrep run locally from the open rule set; CodeQL,
gitleaks, dependency review, Dependency-Check and SonarCloud run first in CI.

**Run in CI (6 Dec).** First runs found three things, all fixed: OSV-Scanner flagged minimatch
(Dependabot PR #18 bumped it); gitleaks flagged the fake GitHub token that `kit-eval.test.ts` plants
on purpose (allowed for that rule and file only, `.gitleaks.toml`); SonarCloud's automatic analysis
ignores `sonar.issue.ignore.*` in `.sonarcloud.properties`, so those rules moved to the project's
settings, and six reviewed findings were accepted there with their reasons.

**Gate met (6 Dec).** On `1e809e4` CI, Security (CodeQL, Semgrep, gitleaks), Mobile and Docs are
green and the SonarCloud quality gate passes with no open bugs or vulnerabilities. `v1.0.0` is
tagged and released with its notes and a CycloneDX SBOM (`ai-qa-platform-v1.0.0.cdx.json`). Phase 5
closed.

## Allure, report hub, KPIs and logging (Phase 4, 1 Dec)

**Built.**

- `pnpm report:allure`: one Allure 3 report for every suite (UI, API, data, mobile, web app,
  contract), plus the k6 thresholds and the latest agent evals converted to Allure; failure
  categories from the triage rules (checked by a test to stay equal), CI system, branch, commit and
  machine on the overview, traces and videos attached, history in one JSON-lines file
  (`allurerc.mjs`). `pnpm report:clean` and `pnpm report:serve` beside it.
- Correlation ids: API and data tests send `x-request-id` and a W3C `traceparent`; the order service
  logs the request id on every line, returns it, and passes it through Kafka and RabbitMQ; the tests
  attach their calls as JSON lines (`api-calls.jsonl`). In Allure a correlated test carries the
  service's own log lines for it, and links to Loki and Tempo. A demo failure (`@demo-failure`,
  skipped unless `AIQA_DEMO_FAILURE=1`) shows it.
- `pnpm report:hub`: one index per run of every report type, present, missing or off
  (`AIQA_REPORTS_OFF`), duplicates listed, every report copied with the same navigation bar, specs
  linked to their reports, and a lineage graph from specs to runs to reports to artifacts.
- The web app's **KPIs** page: pass rate by pipeline (each run now records its CI system), run time
  by suite against the median, failure categories by day, flaky tests.
- CI: GitHub's new `allure` job (history in the Actions cache; on `main` the report is published with
  the docs site at `/allure-report/`), Jenkins and Azure DevOps (Windows) build the report and the hub
  after every run; the optional Jenkins Allure plugin is used when installed. Guide:
  [reports.md](reports.md).
- Fixed on the way: the Windows Jenkins and Azure DevOps pipelines now also run `pnpm ai-kit:check`
  and `pnpm knowledge:check` (Phase 3 had added them only to the Linux files), and tools are started
  with Node instead of a shell, so a checkout path with spaces works ([lessons](ci-lessons.md)).

**Run.** Linux workspace: Prettier, ESLint, type-check, 502 unit tests (26 new), docs site build.
Windows laptop (one machine run, `ci-lock`): unit tests; data suites 70 passed; the demo failure
failed as meant, its attachment showing the service log `order rejected` with the test's request id,
carried over Kafka; contracts 9; API 18; web app 45 (the KPI page included); Allure report of six
suites (API, data, web app, contract, k6, agent evals; 153 results, 52 tests linked, 34 with service
log lines), history kept across two generations; report hub with 11 reports present.

**Green on `30c037e`:** GitHub CI #114 (every job, the web app's page screenshots with the new KPIs
link included) and Jenkins #62, whose Allure report merged UI (217), API (18), data (71) and k6, with
51 tests linked and 33 carrying the service's log lines.

**Completed after (1 Dec).**

- GitHub CI's Allure report now has every suite that can run there: UI, API, data, contract, web app,
  k6 and mobile (the fake-driver workflow is called from CI); the data suite's Allure results are
  mounted out of its container (they were lost before); a `demo_failure` input runs the demo failure
  in CI, to see a failure traced to its logs in that run's report.
- `pnpm k8s:trace` in the nightly Kubernetes workflow follows one request to Loki and Tempo.
- The Allure summary on GitHub's job summary and Azure DevOps' Summary tab; the agents nightly job
  builds an Allure report of the agent evals; `report:clean` also clears the last k6 summary, so a run
  without a load test no longer reports the previous one.
- Dependabot: the weekly update failed on an unused `dotenv` catalog entry (only Lighthouse uses
  dotenv, indirectly), now removed; the `playwright-mcp/` copy (an old snapshot of the root
  `.mcp.json` and `packages/mcp-server` files, with a lockfile Dependabot could not resolve) is removed.
  Playwright MCP itself is unchanged: root `.mcp.json`, `packages/mcp-server`, all eight capabilities.

**Closed (2 Dec).** The Jenkins Allure plugin is set up (Allure 3.16.0, installed automatically) and
Jenkins #66 and #67 show the Allure Report link; the Pages sample report from `main` holds every suite
(364 results). The gate: CI run by hand with `demo_failure` failed only the demo test (70 passed, 1
failed) and its Allure report carried the service's log lines; `pnpm k8s:trace` followed one request to
Loki and Tempo in the Kubernetes workflow. Azure DevOps keeps the Allure summary on its Summary tab (a
full report tab would need a Marketplace extension, not planned).

## AI engineering kit (Phase 3, 1 Dec)

**Built.** One source, `ai-kit/`, synced by `pnpm ai-kit:sync` to GitHub Copilot (`.github/`), Claude
Code (`CLAUDE.md`, `.claude/`) and Codex (`AGENTS.md`, `.codex/`): general and six path-scoped
instructions (Mandatory, Forbidden, one error-message template), 8 prompts, 6 agents, 28 skills (each
with a validated skill card and examples; schemas, references and scripts where they help), and 3
hooks (guard unsafe commands, log every tool call with secrets masked, format after each edit).
Domain knowledge memory in `memories/repo/domain/` (83 records: 70 from `pnpm knowledge:scan`, 13
written by hand) with a validator and a token-budgeted summary. `pnpm review:uncommitted` (plus `.ps1`
and `.sh`), `CODE_REVIEW_GUIDE.md`, `QUICKSTART_REVIEW.md`, `CODEOWNERS`, and
[docs/ai-kit](ai-kit/README.md) with a [samples log](ai-kit/samples.md). CI (all three systems) runs
`pnpm ai-kit:check` (drift and cards) and `pnpm knowledge:check`.

**Run.** Linux workspace: 312 generated files in step, 28 skills valid, 83 records valid; the seeded
review eval finds all 13 planted rule findings and skips the opted-out line; Prettier, ESLint,
type-check, 475 unit tests, docs site build (65 pages, every link resolves). Hooks checked by feeding
them Claude Code and VS Code style events.

**Completed (1 Dec, later).** Every skill now has the full folder anatomy, which the validator
enforces: `assets/` (its output schema, named by the card), `references/`, `scripts/check-output.mjs`,
`examples/sample-output.json` (the golden answer) and `evals/` (a fixture with planted issues and
`expected.json`). Every prompt has `x-version` and an eval in `ai-kit/prompts/evals/<name>/`. 36 evals
in all, scored by one module (`scripts/ai-kit/skill-output.mjs`): `pnpm ai-kit:check` (CI) and
`pnpm aiqa agents eval kit --check` score the golden answers offline; `pnpm aiqa agents eval kit
--record` has the model do each skill's and prompt's work and records recall per version (suite
`kit-evals`, a new stage in the Jenkins agents nightly and in the Allure report). Review of staged
changes only: `pnpm review:staged` / `-Staged` / `--staged`, and `aiqa agents review --staged`, which
reviews the staged content, not the working tree. Linux workspace: 36 evals pass offline, 515 unit tests
plus 1 skipped, Prettier, ESLint, type-check, docs build.

The kit evals ran with the local model in the agents nightly #3 and #4: 17 of 36 pass with
`qwen2.5-coder:7b` (recorded per skill and version, suite `kit-evals`); the stage fails below 40 %.

**Gate met (2 Dec).** `/review-code` on the seeded spec, run by hand in Claude Code and in Copilot
(agent mode), found all 13 planted rule breaks and both judgement findings and left the opted-out line
24 alone; the CLI does the same in CI. Claude Code added two fair extra findings (the second test
depends on the first; the seeded copy must not be committed). Copilot's terminal had no `pnpm` on its
PATH, so the prompt (1.2.0) now falls back to `node scripts/ai-kit/review-uncommitted.mjs`. Phase 3
closed.

## Docs, set-up and strategy (1 Dec)

**Built.**

- README: the problem the repository solves, who it is for, what is stable, beta or experimental, a
  technology stack diagram with versions, screenshots from the web app's visual baselines.
- One command from a fresh clone to a green run: `npx pnpm quickstart` (checks the machine, installs,
  browsers, unit tests, one smoke test; `--check` and `--stack` options), with unit tests.
- Set-up guides in `docs/setup/` (installation, local, Docker, Kubernetes, CI/CD), a FAQ, and an
  enterprise deployment guide that says plainly what the chart assumes and what a shared cluster needs.
- Architecture split into four pages with nine diagrams: components, execution flow, test data,
  AI flow, self-healing, agent communication, reporting, one order end to end, CI/CD and the lock.
- Demo scenarios, enterprise readiness, security and AI guardrails (with what is not covered yet),
  a test strategy and plan, and a STRIDE threat model.
- CONTRIBUTING: how to add an adapter, a detector, an agent, a report type and a CI provider.
  Pull request and issue templates, `SECURITY.md`, `CODE_OF_CONDUCT.md`. Docs site sidebar regrouped.

**Run.** Linux workspace: docs site build (63 pages, every internal link resolves), Prettier, ESLint,
type-check, 460 unit tests. Diagrams with branching checked by rendering them.

**Green on `96a8c16`, in every CI system:** GitHub CI #111, Docs site #25 (the new pages live),
Mobile fake driver #26, Mutation #2, Android #11, Kubernetes #14; Jenkins #59 (12 min) and agents
nightly #2; Azure DevOps run 63 (34 min, Android 15 min and k6 `load` included). Two Azure DevOps
fixes on the way: the nightly schedule had never been registered (synced; first scheduled run
2 Dec), and the Linux pipeline is disabled because Microsoft-hosted jobs now need Azure billing
([lessons](ci-lessons.md)).

## After M3: CI triggers, quality gates and agent judging (30 Nov)

**Built.**

- **CI triggers split.** Jenkins builds every push (polling); Azure DevOps no longer builds on push.
  It runs nightly at 02:00 IST with the Android suites and the k6 load profile on, and by hand with
  any parameters. Fewer builds queue behind the machine lock, and the heavy suites still run daily.
- **Kafka 4.2 and 4.3.** The stack runs `apache/kafka:${KAFKA_VERSION:-4.3.2}`; a GitHub job
  (`data-kafka-4-2`) runs the data suites against 4.2.2 too, the newest broker `@platformatic/kafka`
  lists as tested, so a break on either is seen.
- **`pnpm audit` clean.** Scoped overrides in `pnpm-workspace.yaml` lift `glob`, `minimatch` and `qs`
  where the advisories were (Allure, Stryker, ESLint's `readdir-glob`, `typed-rest-client`).
- **Mutation testing.** Stryker (`pnpm test:mutation`, weekly in `.github/workflows/mutation.yml`)
  mutates the self-healing engine and the triage rules. The first run caught 61.6% of mutants; it
  pointed at untested boundaries, and 24 new unit tests (`triage-rules.test.ts`,
  `strategies.test.ts`) raised it to 75.4% (rules 88%, strategies 84%). The build fails below 70%.
- **Agent writing judged by a model.** `aiqa agents judge <agent|all> [--record]` scores the run
  reporter's and the planner's writing 1 to 5 against a rubric with a second model
  (`AGENT_JUDGE_MODEL`). The judge is trusted only if it scores a hand-written good sample above the
  gate and a poor one below it, by a point or more. `Jenkinsfile.agents-nightly` runs the labelled
  evals and the judge on the laptop every night at 03:00 under the machine lock.
- **Web app screenshots.** A `visual` Playwright project compares seven dashboard pages with saved
  pictures; GitHub's `web-visual` job runs it in the Playwright container against Keycloak, and makes
  the baselines on its first run (or when asked) as an artifact to commit.
- **Fixes.** The gRPC test binds port 0 (Windows reserves random port ranges for Hyper-V and WSL:
  EACCES on the laptop). The generator is told to repeat the seed's setup (sign-in) before a
  scenario that takes it for granted, the failure `qwen3:8b` showed. A machine-lock left by a build
  that a Windows restart ended is taken over at once (see [`ci-lessons.md`](ci-lessons.md)).

**Run.** Linux workspace: type-check, lint, 457 unit tests (one skipped there), Prettier. Windows
laptop: install, audit clean, type-check, lint, 458 unit tests. The kind cluster rebuilt from the
current chart on Kubernetes 1.37.0 (13 min); data suites in the cluster: 64 passed, 5 skipped; then
stopped again, restart policy `no`. Live judge on the laptop (`qwen2.5-coder:7b` judged by
`qwen3:8b`, CPU only, 47 min): the judge was trusted for both agents (good samples 5 and 4.75, poor 1
and 1.75). The planner passed at 4.38. The run reporter missed the gate at 3.45: one summary grouped
three failures under one cause and was rejected for not naming them, one buried a 50% LCP regression
under "completed successfully", and the rubric marked a run with no failures down on "failures
explained". The rubric now asks that question only of runs with failures, and the reporter is told
that a regression needs action and to copy every failed title. Rerun: 4.55, passed (33 min).

**Run since (30 Nov to 1 Dec).** Kafka 4.2 data suites and the web app visual job green from their
first GitHub run (CI #108); the visual job compared against the committed baselines from CI #110.
Mutation testing #1 and #2: 74.6%. Jenkins agents nightly #1 and #2 (70 and 66 min): every agent
above its gate, judge trusted, run reporter 4.55, planner 4.13. The generator on `qwen3:8b` timed out
after 15 min on the laptop CPU (thinking mode), so its sign-in fix is still unchecked on that model;
it passes on `qwen2.5-coder:7b`. Kafka 4.2.2 was left to the GitHub job rather than pulled here.

## Mobile Sprint M3: platform and CI (24 Nov)

**Built.**

- The M2 leftovers on ApiDemos: date and time pickers, tabs, fling, the app in French (Android
  13's per-app language), airplane mode.
- Mobile web: a local page in Chrome on the device through Appium and Chromedriver (a form, page
  width, pinch-to-zoom), the same page through Playwright's experimental Android API for
  comparison, and the demo app's in-app web page (switching to the WEBVIEW context and back).
- Checks on the demo app: screens compared with saved pictures, an accessibility audit of every
  screen's UI tree (a label for every control, 48 dp touch targets), cold start, memory and CPU
  with budgets, recorded as run-history metrics.
- The platform around it: self-healing screen objects on the shared healing engine
  (`aiqa agents heal-review --package mobile` turns a heal into a patch), triage rules and three
  labelled cases for device and Appium failures, review rules for mobile specs and screen objects,
  test selection and flaky reruns for the mobile suite. The dashboard and `aiqa perf` show it
  with no change.
- CI: a `RUN_MOBILE` parameter in the Windows Jenkinsfile and `runMobile` in the Windows Azure
  DevOps pipeline (off by default; it boots the emulator under the machine lock), and a GitHub
  Actions workflow for an emulator on a Linux runner, nightly and on demand, given as YAML to
  paste (this setup does not write workflows).
- `pnpm mobile chromedriver` and `pnpm mobile emulator --wait`.

**Run**

| Check                                                     | Where                                 | Result                                                                                                                                                                |
| --------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests (whole repository)                             | Linux workspace                       | 416 passed, 1 skipped                                                                                                                                                 |
| Fake-driver suite                                         | Linux workspace                       | 8 passed                                                                                                                                                              |
| Type-check, lint, Prettier, `agents review`               | Linux workspace                       | Clean                                                                                                                                                                 |
| All four Android projects on the emulator, twice (29 Nov) | Laptop, API 34                        | 72 passed both times (10.4 min, then 14.5 min)                                                                                                                        |
| Pipelines (the M3 gate)                                   | Jenkins, Azure DevOps, GitHub Actions | Green in all three on 30 Nov (`53c3c26`): Jenkins #53 and Azure DevOps with every stage, 72 of 72 Android; GitHub Android #9, 70 of 70. Failures on the way are below |

**Found on the emulator**

- **Chrome and WebView started at version 113** on the Google Play image, and Chrome for Testing
  starts at 115, so `pnpm mobile chromedriver` falls back to Google's older Chromedriver store for
  versions before 115. Both stores report an MD5 with each file; the script checks it, then runs
  the binary to confirm its version. By 29 Nov the emulator's Chrome had updated itself to 158
  with no sign-in, so the version is not fixed: the pipelines run `pnpm mobile chromedriver` before
  every Android run, and it fetches whatever matches.
- **Appium only runs Chromedrivers it knows.** appium-chromedriver checks each driver's SHA-256
  against the list it ships, and skips any other without saying so at the default log level. The
  list stops at 158.0.8127.36, so the 158.0.8127.88 we fetched for Chrome 158 was ignored and every
  Chrome test failed with "No Chromedriver found". `pnpm mobile chromedriver` now also records the
  checksum of each driver it has checked in appium-chromedriver's per-user trust store
  (`%LOCALAPPDATA%\appium-chromedriver-nodejs\Data\trusted-checksums`), as Appium does for drivers
  it downloads itself. Per user: it runs in the pipeline, as the account that then runs Appium.
- **The headless CI emulator is two to three times slower** (software renderer on a 4-core laptop
  at 100% CPU): the suite needs 40 to 50 minutes, a relaunch plus two deep links took over 90 s,
  the WebView context took longer than 30 s to appear, the first location fix was slow, and the
  UiAutomator2 server crashed twice during carousel swipes. In CI the test timeout is now 180 s and
  the expect timeout 30 s, the UiAutomator2 server gets 120 s to start, and the Android stage runs
  last with 75 minutes, so a slow device can no longer skip the data suites and the load test.
- **The Play Store updated the WebView in the middle of a run** (Azure DevOps 20261129.10): the
  Chromedriver step saw WebView 113 and fetched its driver, then the WebView became 157 and the
  WebView tests failed with "No Chromedriver found that can automate Chrome '157.0.8103'". The
  Chrome 158 driver was trusted and used, and the data suites and the k6 load test passed in that
  run. `pnpm mobile emulator` now switches the Play Store off on the test emulator after boot, so
  Chrome and the WebView keep the versions the Chromedriver step saw
  (`adb shell pm enable com.android.vending` turns it back on).
- **Appium's location read returns a cached fix.** `getGeoLocation` asks the Appium Settings app,
  which answers with the fix it cached last until told to refresh; on the laptop it happened to
  refresh in time, on the CI emulator it kept answering with a fix from before the test
  (39.24, -123.15) for the whole minute. The test now sets the location, calls
  `mobile: refreshGpsCache`, then reads (checked by hand on the emulator: stale before the refresh,
  12.9716, 77.5946 after).
- **Azure DevOps 20261129.10 (30 Nov): 70 of 72 Android tests passed in 34.8 min**, with the data
  suites and the k6 load test green in the same run. The two failures are the WebView update and
  the cached location above. Of the 94 minutes the run took, 34 were spent waiting for a lock a
  dead Jenkins build had left (fixed below) and about 6 on the two failing tests and their retries.
- **No screen recording on every CI test.** The recorder encodes video on the emulator for each
  test, and the headless CI emulator has no CPU to spare. In CI only retries are recorded now
  (`AIQA_MOBILE_VIDEO=retry`, the CI default; a first failure still gets its screenshot, UI tree
  and device log, and is retried anyway). The laptop keeps recording every test and attaching the
  failing ones' videos.
- **Azure DevOps 20261129.12 failed on the k6 stress profile** (30 Nov): end-to-end p95 6.94 s
  against the 2 s target, with every order confirmed and no failed request. Two causes, and one
  design fix:
  - The idle kind cluster (`aiqa-control-plane`, 23 pods) was running and took 1.5 to 3.5 CPUs and
    5.4 GB of Docker's VM. On the laptop with it running, stress handled 53 orders a second, 3% of
    orders were not confirmed within 10 s, and end-to-end p95 was 9.9 s. `pnpm perf:load` now warns
    when other containers share Docker with the stack (an Azure DevOps warning on the run).
  - RabbitMQ's Erlang schedulers busy-waited: 2 to 3.3 CPUs with every queue empty. Switched off
    (`+sbwt none`) in `stack.compose.yml`.
  - Stress is meant to go past what the machine can serve, so it is now gated on correctness only
    (under 1% failed requests, over 99% confirmed, endpoints under 1 s at p95); the end-to-end
    time is measured and kept in the run history. Smoke and load keep the 2 s end-to-end target.
  - With the cluster paused: every stress threshold held, 14,461 orders all confirmed, 0 failed
    requests, POST p95 19 ms, GET p95 46 ms, end-to-end p95 5.5 s (median 33 ms).
- **Azure DevOps 20261130.2 was abandoned: the machine ran out of memory** (30 Nov). Docker Desktop
  restarted mid-run (the data suites were skipped as "Docker not running") and brought the kind
  cluster back with it: it had stopped with exit code 137, and its restart policy was on-failure.
  The emulator then booted beside Docker's VM (up to 16 GB: WSL's default is half the RAM), the
  cluster's 4 GB and desktop apps; available memory fell to a few GB, the CPU sat at 99%, and Azure
  DevOps lost contact with its agent. The run's lock was left behind and the next run waited on it.
  - The cluster is stopped with its restart policy set to `no`, so Docker no longer starts it on its
    own (`docker start aiqa-control-plane` when it is wanted).
  - `ci-lock acquire` takes over at once from an earlier build of the same system (`ado-51` when
    `ado-52` asks): each system runs one build at a time on this machine, so it has ended.
  - `pnpm mobile doctor`, the first Android step, now fails when less than 5 GB is available before
    an emulator boots (`AIQA_MIN_FREE_MEMORY_GB`), instead of starving the agent.
  - Not changed (a Windows setting, yours to make): WSL keeps memory Docker no longer uses. A
    `%USERPROFILE%\.wslconfig` with `[wsl2]` `memory=10GB` and `[experimental]`
    `autoMemoryReclaim=dropCache` caps Docker's VM and gives freed memory back, then `wsl --shutdown`
    once to apply it.
- **A force-aborted Jenkins build left the machine lock behind.** #40 was aborted twice, which kills
  the post steps, so its release never ran and the next Azure DevOps run waited 30+ minutes for a
  finished build (freed by hand with `node scripts/ci-lock.mjs release jenkins-40`). Both pipelines
  now free the machine first in their final steps, before the reports, and a lock is taken over
  after 210 minutes (the pipelines' own limit) instead of 150, so a long live run is never taken over.
- **GitHub's emulator left the hidden logo's caption below the fold** (Android #8, 30 Nov): the
  scroll stopped as soon as the logo showed, and on that screen the "You found me!!!" text under it
  was still just off the bottom. The scroll now runs until the caption itself shows. It passed on
  the laptop's emulator, then in Android #9.
- **What the fixes did to the time.** Jenkins #53 ran every stage, the stress profile and the
  Android suite included, in 28.8 min, with the 72 Android tests in 13.3 min; the Azure DevOps run
  of the morning before needed 34.8 min for the Android tests alone. The difference: no screen
  recording on every CI test, no idle kind cluster and RabbitMQ busy-waiting beside the emulator,
  and a `.wslconfig` cap that keeps Docker's VM from taking the memory the emulator needs.
- **Appium's connectivity report reads settings, not radios.** In airplane mode it said Wi-Fi and
  data were on (Android keeps `wifi_on` as 3, "on, but airplane mode") while nothing could be
  reached. The test checks what a user gets: whether Android has an active network, and whether
  the Wi-Fi radio is on. The same was true after switching Wi-Fi back on: the setting returns at once, the
  connection a few seconds later, which made the next test fail once.
- **The demo app draws edge to edge**, so its content view covers the status bar, and cropping the
  bars off a screenshot masks nothing: the first saved pictures had the clock in them. The visual
  tests now freeze the status bar with Android's System UI demo mode (12:00, full battery, no
  notification icons) and leave it afterwards.
- **Accessibility findings in the demo app** (not ours to fix, so pinned as known issues: a new
  one fails the test, and one going away does too). Every control has a label. Too small to tap
  (under 48 x 48 dp): the Login and Sign up tabs (40 dp tall), the email, password and text
  fields (40 to 46 dp), the dropdown (40 dp), the switch (46 x 27 dp) and the puzzle's reset
  button (26 x 27 dp).
- **Per-app language works on an unrooted image** (`cmd locale set-app-locales`): ApiDemos' own
  texts are English only, but the date picker it opens shows "Annuler", "mar. 24 nov." and weeks
  starting on Monday.
- **The first pipeline runs (24 to 29 Nov).** Jenkins #34 and Azure DevOps #37 failed on a network
  outage on the laptop, not on the code: from 17:43 IST Windows could not resolve dev.azure.com
  (the Azure agent dropped off after its API and UI suites had passed), and Jenkins' API specs
  got `ENOTFOUND` for restful-booker and the countries API. All three answered again on 29 Nov.
  On GitHub, `ci-mobile-fake-job.yml` had been saved as a workflow although it was only a job,
  so GitHub could not read it (now `mobile-fake.yml`, a whole workflow), and the Android job
  failed 16 of 71 nightly: its emulator had the action's default hardware, a small low-density
  phone, so the demo app's tab bar measured under 48 dp on every screen, list rows were shorter
  than expected and the hidden logo was out of reach. The job now uses the laptop's profile
  (Pixel 7, 420 dpi). The other failures were fixed in the code: Chrome on an unrooted image
  reads Chromedriver's flags only as the debug app (it sat on its welcome screen); runners drop
  ping, so "online" is now Android's own active network; the WebView context can vanish while
  its page reloads, so the switch is retried; WebdriverIO 10 drove Chrome over WebDriver BiDi and
  waited for a navigation event Chromedriver 113 never sends, so every page load timed out (now
  classic WebDriver for that session); the test server closes Chrome's open connections
  when it stops; and the Playwright-for-Android spec ran in two projects, because `/android\//`
  also matched `playwright-android/` (each project now matches its own folder only).
- **The Android stage ran over an hour in Jenkins and Azure DevOps (29 Nov).** Both run as Windows
  services with no desktop; there a windowed emulator rendered so slowly that Android put "System
  UI isn't responding" over the screen, every test waited out its timeout behind it, and each was
  retried (Azure DevOps then queued behind Jenkins for the machine). The pipelines now start the
  emulator headless on the software renderer (`--no-window`, as on GitHub), `pnpm mobile emulator
--wait` switches Android's error dialogs off and waits until nothing covers the screen, the
  device check fails at once if something does, CI stops after 10 failures, and the Android stage
  has a 45-minute limit. The carousel swipe needed one more change for the slower renderer: a
  swipe that starts and springs back looked moved mid-animation, so it now counts only once the
  card has settled.
- **Healing on a real screen**: a screen object asking for `button-LOG-IN` failed with "Suggested
  fix: byId('button-LOGIN')", and in runtime mode carried on with the real button.

## Mobile Sprint M2: native depth (24 Nov)

**Built:** screen objects for ApiDemos (`src/screens/apidemos.ts`) and 26 new tests. Against
ApiDemos: check boxes, radio buttons, star, toggles, spinner, seek bar and rating bar; a popup menu,
its submenu, a long-press context menu, toasts; scrolling a list to an item with `UiScrollable`, and
the same screen reached through the menus and by its activity; the notification shade; device
state (orientation, clipboard, geolocation, Wi-Fi off and on, device and battery info); uninstall
and reinstall. Against the demo app: the permission dialog (deny, allow while using, granted from
outside the app), data kept or lost across a restart and after "Clear storage", and deep links.
Hybrid WebView and pinch move to M3; [the plan](mobile-plan.md) lists what else did.

**Run**

| Check                                       | Where           | Result                                       |
| ------------------------------------------- | --------------- | -------------------------------------------- |
| Unit tests (whole repository)               | Linux workspace | 396 passed, 1 skipped                        |
| Fake-driver suite                           | Linux workspace | 8 passed                                     |
| Type-check, lint, Prettier, `agents review` | Linux workspace | Clean (one title reworded)                   |
| Whole mobile suite on the emulator, twice   | Laptop, API 34  | 48 passed both times (8.3 min, then 8.2 min) |

**Found on the emulator**

- **A defect in ApiDemos.** It targets SDK 33 but does not declare `POST_NOTIFICATIONS`, so Android
  13 and later block every notification it posts. The shade test posts from Android's shell
  instead (`cmd notification post`), which needs the Appium server's `adb_shell` feature. That
  feature runs any shell command on the device, so it is switched on for this server only, which
  listens on 127.0.0.1.
- **Shell arguments.** `mobile: shell` joins its arguments into one command line on the device, so
  a title with spaces arrived as "Order" with the text "shipped". Each argument is now quoted for
  the device's shell.
- **Bundled notifications.** Once an app has several notifications, System UI groups them and the
  title moves from `android:id/title` to `com.android.systemui:id/notification_title`. The test
  looks for both and uses a new order number each run, so a leftover cannot pass it.
- **Dropped gestures.** In the first two-run sign-off, two tests failed once each and passed in the
  other run: the shade ignored a dismiss swipe (the recording shows the notification still there),
  and the carousel ignored a swipe (the M1 test, which had passed in every earlier run). Both now check the
  result and repeat the gesture only if nothing changed: the carousel swipe once more, the
  notification fling up to three times. A gesture that worked is never doubled, and the tests still
  check the exact card and that the notification is gone. Each passed three times in a row; the
  two-run sign-off was then started again from the beginning.
- **Evidence timing.** The failure evidence is taken after `afterEach`, which had already closed the
  shade, so the screenshot showed ApiDemos instead of the shade; the screen recording showed it.
- **Toasts** are found by their text in the locator and checked for presence. Reading the text of
  a toast element found earlier fails, because the toast has already gone.
- **Menus.** "Edit" in the popup menu is a submenu (Edit header, Share), not a plain item; the
  context menu's header is `android:id/title`.
- **Deep links** sent before React Native has loaded are dropped; the test waits for the home
  screen first. Right after "Clear storage", Android can ignore the first launch, so the reset
  retries it.
- **The demo app's empty texts differ:** memory shows "— empty —", the disk stores "— nothing saved
  yet —".
- **Permissions** can be read and changed with `mobile: getPermissions` and `changePermissions` on
  the Google Play image, which has no root.
- **Jenkins #31's Firefox failure** was load on the laptop from the Android SDK install that ran at
  the same time; the same tests passed locally and Jenkins #32 passed (Firefox 21 of 21).

## Mobile Sprint M1: the foundation (24 Nov)

The plan is [docs/mobile-plan.md](mobile-plan.md): Appium 4.0.1 and the UiAutomator2 driver 10.0.0,
driven by WebdriverIO 10.2 inside Playwright Test fixtures, on an Android emulator, against
WebdriverIO's native demo app (MIT) and Appium's ApiDemos (Apache-2.0).

**Built:** `packages/mobile-framework`. An Appium server per worker, started from the package's own
`node_modules` with `APPIUM_HOME` pointing at the package, so the pinned drivers are the ones
loaded and nothing is installed globally. One session per worker; the app is relaunched before
each test. On failure the report gets a screenshot, the UI tree, logcat, that test's Appium log
and the screen recording. Screen objects for the demo app (accessibility IDs from its source).
21 Android tests: navigation, sign-in and sign-up, form controls, system alerts, swipe, scroll,
drag and drop, and the app lifecycle. 8 framework tests against Appium's fake driver, which need
no device. 13 unit tests. `pnpm mobile doctor | apps | emulator`.

**Checked before choosing:** WebdriverIO 10 names Appium 3 as its minimum and says nothing about
Appium 4, which went stable on 15 Nov. A WebdriverIO 10.2 session against Appium 4.0.1 passed
every call the framework uses, so the current versions were kept; Appium 3.9.1 with UiAutomator2
8.7.3 is the fallback. Both app downloads match their published SHA-256.

**Run**

| Check                                | Where              | Result                                                                                                                  |
| ------------------------------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Fake-driver suite                    | Linux workspace    | 8 passed                                                                                                                |
| Unit tests (whole repository)        | Linux workspace    | 393 passed, 1 skipped                                                                                                   |
| Type-check, lint, Prettier, licences | Linux workspace    | Clean; 3 new licence exceptions, each with its reason                                                                   |
| `pnpm mobile apps`                   | Linux workspace    | Both apps downloaded, hashes verified, second run skips                                                                 |
| Android project without a device     | Linux workspace    | Stops at the `device` setup step with the list of fixes                                                                 |
| Install, type-check, lint, licences  | Laptop             | Clean (1003 packages, 4 named licence exceptions)                                                                       |
| Unit tests (whole repository)        | Laptop, Node 24.22 | 394 passed                                                                                                              |
| Fake-driver suite                    | Laptop             | 8 passed                                                                                                                |
| `pnpm mobile doctor --accel`         | Laptop             | SDK, JDK 26, driver and emulator found; WHPX usable. Missing: the system image, the `aiqa_api34` emulator, the two apps |
| Android suite on the emulator, twice | Laptop, API 34     | 22 passed both times (7.0 min, then 4.7 min)                                                                            |

**Found on the way**

- The test image does a frozen install of the packages it lists; the mobile package is left out on
  purpose (Appium and the driver would add about 50 MB), and the one unit test that needs the
  drivers skips there.
- WebdriverIO 10 no longer has `isW3C` (every session is W3C), and Appium returns capabilities
  without the `appium:` prefix. The fake-driver suite caught both.

**On the emulator (24 Nov).** Each finding was checked against the app's real UI tree, saved by a
probe that opens every screen, not guessed from the app's source:

- **Speed.** UiAutomator2 waits for the app to go idle before every step; a React Native app with
  animations never does, so each step waited for the timeout. `settings[waitForIdleTimeout]: 0`
  took a five-screen tour from minutes to 36 s.
- **Alerts.** React Native shows AndroidX dialogs: the title's ID is the app's own
  (`com.wdiodemoapp:id/alert_title`), not `android:id/alertTitle`, and Android draws button labels
  in capitals.
- **An accessibility bug in the app.** The Inactive button is disabled in React Native only;
  Android reports it enabled, so a screen reader announces it as usable. The test checks what the
  user gets (a tap does nothing) and the comment records the bug.
- **Carousel.** Titles are upper-cased by the app, and sit next to the `card` view rather than
  inside it. Hand-built W3C touch moves did not move the carousel or scroll the page;
  UiAutomator2's own `mobile: swipeGesture` and `mobile: scrollGesture` do, and stay away from
  the screen edges.
- **The notification shade.** One stray swipe from the top edge pulled it down and hid the app from
  every later test. Each test now starts by collapsing it (`mobile: statusBar`).
- **Puzzle.** The success view fires confetti drawn over it, which swallows taps for about 3 s and
  makes "is displayed" flicker. Retry taps until the puzzle is back; "solved" checks presence.
- **Cold start.** After a reboot, loading the UiAutomator2 driver took 109 s (cold disk cache,
  Windows Defender scanning each file) against 15 s warm; the server now gets 3 minutes.
- **A cold emulator boot** can take longer than Appium's wait; the run script boots the emulator
  first and waits for `sys.boot_completed` (64 s on the laptop).
- **The laptop shut itself down at 12:18** (a Windows-initiated power off, not a crash), mid-run.

## AI features, audit fixes and a walkthrough (23 to 24 Nov)

Before the mobile sprint: the AI items the audit marked partial, its small fixes, a decision on
what to leave out, and a way to show the platform in ten minutes. Payments testing is not in scope.

**Built**

- Agents learn from people: `aiqa agents feedback triage <id> <label>` records a decision in
  `.aiqa/agents/decisions.jsonl`. Triage answers an exact repeat from it before the rules, and gives
  the model similar past decisions as examples. Healing review skips a fix someone declined before.
- Risk-based test selection: `aiqa select` reads the import graph and `test-impact.json`, ranks the
  specs a change can break by run history, fits a time budget, and prints the commands. It names
  changed files that only unit tests cover, and files nothing covers.
- Test review: `aiqa agents review` checks changed specs against 12 house rules (fixed waits, XPath,
  force clicks, tokens in code, and more), adds the model's findings, and writes a pull-request
  comment. Exit code 1 on a must-fix. The repository has 0 findings across 120 spec files.
- Small fixes: a TLS edge (Caddy) in front of the order service with a TLS spec (1.3 and 1.2 only,
  certificate, redirect, HSTS); the same smoke checks against Docker and Kubernetes (`pnpm
test:matrix`); a console reporter chosen by `PW_CONSOLE_REPORTER`.
- [ADR 0017](adr/0017-what-the-platform-leaves-out.md): Vue, Angular, Excel and AI screenshot
  analysis are left out on purpose.
- [The ten-minute walkthrough](walkthrough.md) and `scripts/demo-frames.mjs`, which captures the
  demo frames.

**Run on the laptop**

| Check                                     | Result                                                                |
| ----------------------------------------- | --------------------------------------------------------------------- |
| Type-check, lint, Prettier, licences      | Clean                                                                 |
| Unit tests                                | 381 passed                                                            |
| `aiqa select` on this branch              | 66 files changed, includes the lockfile: run everything (correct)     |
| `aiqa select` for the cart page object    | 1 spec (checkout), with its real history                              |
| `aiqa agents review` on the changed specs | Nothing to change                                                     |
| UI specs touched by the review comments   | 31 passed, 1 skipped on purpose                                       |
| Data suites with the TLS edge             | 69 passed, TLS 5 of 5                                                 |
| Environment matrix, Docker and kind       | 10 of 10 (9 of 10 before the fix below)                               |
| Helm render                               | `AUTH_ISSUER` and `AUTH_JWKS_URL` set when Keycloak is on             |
| In-cluster data Job, auth on              | 64 passed, 5 skipped (the TLS spec: no edge in the cluster)           |
| Demo frames and `docs/assets/demo.gif`    | 5 frames from real runs; GIF joined with ffmpeg (the laptop has none) |

**What the runs found**

- The matrix found that the order service in kind accepted product writes without a token: the chart
  never set `AUTH_ISSUER`. The chart now points the service and the test Jobs at the in-cluster
  Keycloak.
- The edge's health check called `localhost`, which resolved to IPv6 where Caddy's admin port does
  not listen. It now calls `127.0.0.1`.
- The TLS spec ran inside the cluster, where there is no edge. The chart now sets
  `EDGE_HTTPS_URL=none` and the spec skips there.
- The token-expiry test in the cluster failed once and passed on retry; it waits for a short-lived
  token to lapse, so it is timing-sensitive under load.
- `demo-frames` ran `pnpm` through a shell, which found nvm's old corepack and failed. It now runs
  the CLI with this node and tsx.

## CI on the laptop: Docker update, two pipelines at once, a stray folder (23 Nov)

Jenkins #25 to #27, the Azure DevOps Windows run and two Dependabot updates failed on the evening of
23 Nov. None of it was a product bug:

- **Docker Desktop updated itself (4.100.1) at 19:31 IST**, in the middle of Jenkins #26: it stopped
  the containers and the engine, installed, and did not start again. #26 failed at Keycloak, #27 marked
  itself unstable and skipped the data suites (as designed), and Azure DevOps failed its Docker check.
- **The Azure DevOps Docker check failed instead of warning**: Windows PowerShell turns docker's stderr
  into a terminating error under the task's default `stop`, and the task fails on the exit code. It now
  runs with `errorActionPreference: continue` and `ignoreLASTEXITCODE: true`.
- **Jenkins and Azure DevOps build every push on the same laptop at the same time**: twice the
  browser load (Jenkins #25's Firefox timeouts) and one shared Docker stack that the first to finish
  takes down. Both now take a machine-wide lock first (`scripts/ci-lock.mjs`, a file created
  atomically in ProgramData, released at the end, taken over after 150 minutes if a build died), so
  the second one waits.
- **Azure DevOps run 20261123.12**, the first after the fixes above, failed at "order service is
  unhealthy" 11 seconds after it started; Jenkins #28 straight after it was green (order service ready
  in 9.5 s, no restarts). The health check had no start period, and `compose --wait` printed no reason.
  Now the check has `start_period: 60s` (checked every second until the first pass), and `stack:up`
  (`scripts/stack.mjs`) prints the state and last log lines of every service that is not healthy, then
  tries once more without rebuilding. On the laptop after the change: stack up first time, data suites
  64 of 64, unit tests 342.
- **Dependabot** failed on `/playwright-mcp`: a copy of the Playwright MCP files had been committed in
  a folder of that name, with its own `package.json` and lockfile. The folder is removed.

## Playwright MCP with every capability (23 Nov)

`@playwright/mcp` is registered in the root `.mcp.json` as `playwright`, with all eight capabilities
(core, network, storage, testing, vision, PDF, DevTools, config: 72 tools). Every release of it pins an
alpha Playwright, so an override runs it on the repository's 1.65.1 (release 0.0.84, built on 1.65):
one Playwright, one set of browsers. See [Playwright MCP](playwright-mcp.md).

| Check                                                                | Where                     | Result                                                                                                      |
| -------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Tool groups (`tests/playwright-mcp.test.ts`, in `pnpm test:unit`)    | Linux workspace           | 5 passed: 72 tools with the config, 25 core without it                                                      |
| Every group against a local orders page (`pnpm test:mcp:playwright`) | Linux workspace, Chromium | 8 passed: snapshot refs, form fill, verify, locators, storage, mocked API, click by coordinates, trace, PDF |
| Lint, type-check, unit tests, licences                               | Linux workspace           | Clean; 331 unit tests; 874 packages allowed                                                                 |
| The same on the Windows laptop                                       | Windows laptop            | Clean: one `playwright-core` (1.65.1), 332 unit tests twice, live 8 of 8, docs and licences                 |

On the laptop the first unit run timed out two `heal-branch` tests (real `git` commands, 5 s limit,
with the new MCP tests starting processes alongside), and the live test's clean-up waited on the
browser's open connections. The git tests now allow 30 s and the clean-up closes those connections;
both runs after that were clean.

## Capability gap sprint (23 Nov)

The [capability audit](capability-audit.md) scored the repository against a 283-item enterprise
Playwright checklist: 230 built, 24 partial, 29 missing. This sprint closed 40 of the 53; the audit now
reads 270 / 9 / 4, and the four still missing are left out on purpose (Vue, Angular, Excel, AI
screenshot analysis).

Built:

- **Browser APIs** on a local https page (`src/local/site.ts`): clipboard granted and refused, WebAuthn
  with a CDP virtual authenticator, notifications (full Chromium: the headless shell has none), a fake
  camera and microphone.
- **Devices**: a `tablet` project (iPad Pro 11, WebKit) for the smoke specs; touch with `hasTouch`,
  `tap()` and a CDP swipe.
- **Files, network, visual**: several uploads and the `filechooser` event, the downloaded CSV's content,
  request modification (headers, method, body, `route.fallback`), full-page screenshots, `mask`, `style`
  and `stylePath`.
- **Debugging**: `pnpm test:debug`, an automatic `networkLog` fixture that names slow requests and
  attaches every request of a failed test, trace chunks, `page.pause()` behind `PWDEBUG`.
- **State and data**: IndexedDB in storage state, a `cleanup` teardown project, CSV and YAML readers
  in the test-data engine (schema-checked, errors name the file, row and field) with a data-driven spec.
- **Security of our own web app**: CSRF from a page on another site and from a foreign Origin, both
  refused while the admin is signed in; stored markup in a test title shown as text, never run.
- **Docs and editor**: `CONTRIBUTING.md` with the coding standards, a troubleshooting page, a cheat
  sheet, a Selenium-to-Playwright guide, design patterns and SOLID in the architecture page,
  `.vscode` settings and recommended extensions.

| Check                               | Where          | Result                                                                                  |
| ----------------------------------- | -------------- | --------------------------------------------------------------------------------------- |
| Install, type-check, lint, licences | Windows laptop | Clean (873 packages, `yaml` 2.9.1 added)                                                |
| Unit tests                          | Windows laptop | 327 passed (19 new for the CSV and YAML readers)                                        |
| Prettier                            | Windows laptop | Repository clean (only the local, git-ignored `.claude/settings.local.json` is flagged) |
| Docs site build and link check      | Windows laptop | 41 pages, every internal link resolves                                                  |
| Nine new feature specs, Chromium    | Windows laptop | 25 passed                                                                               |
| CSV and YAML data-driven spec       | Windows laptop | 12 passed (SauceDemo)                                                                   |
| `tablet` project (smoke)            | Windows laptop | 5 passed                                                                                |
| Visual specs with `stylePath`       | Windows laptop | 4 passed, baselines unchanged                                                           |
| Web app (`pnpm test:web`, Keycloak) | Windows laptop | 43 passed, including the 3 new security specs                                           |

The screenshot spec was also repeated three times in the Linux workspace (9 of 9).

## After Phase 5: six improvements (23 Nov)

Built, then run on the Windows laptop:

1. **A nightly cluster workflow** (`.github/workflows/kubernetes.yml`): kind and Helm on a GitHub
   runner, `pnpm k8s:up`, then the data, UI (Chromium, Firefox, WebKit) and load suites as Jobs, with
   the reports kept as an artifact. Its first run on GitHub (23 Nov) built the stack and passed the
   data and UI steps, then failed at the load step: see the fix below.
2. **The nine agent evals on `qwen3:8b`**, thinking off (`AGENT_THINK=false`, new: qwen3 reasons
   before every answer by default, several times slower on a CPU).
3. **Playwright's planner, generator and healer against ours**: `pnpm aiqa agents compare plan | spec
| heal-task | heal` scores both sides with the checks our evals use; the healing score also fails a
   fix that weakens an assertion. Runbook: [agents-vs-playwright.md](agents-vs-playwright.md).
4. **k6 metrics over OpenTelemetry** into Prometheus's OTLP receiver, replacing the remote-write
   output k6 3 removes. The "Load tests" dashboard now works its percentiles out from histograms.
5. **Firefox and WebKit in the cluster**: `pnpm k8s:test ui all-browsers`; the browser server gets
   1 CPU and 2 GiB for three engines.
6. **The items the Phase 5 plan deferred**: RabbitMQ (the order service fans each outcome out on
   the topic exchange `orders.events`; suites for its notifications and for dead-lettering, expiry,
   redelivery, mandatory returns and prefetch), a gRPC API (`proto/orders.proto`: place, read, and a
   stream that follows an order until it is decided; suites for status codes, deadlines and
   agreement with HTTP), and PDF reports (`pnpm report:pdf`, the run-history dashboard printed by
   Chromium in a print layout).

| Check                                  | Result                                                                                        |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Typecheck, lint, prettier, docs build  | passed                                                                                        |
| Unit tests                             | passed (319 in the workspace: gRPC handlers, compare scoring, PDF input, agent fixes)         |
| Licence gate                           | all allowed (873 packages in the workspace, with `amqplib` and `@grpc/*`)                     |
| Data suite, Docker (`pnpm test:data`)  | 64 tests; the 9 RabbitMQ ones passed after the fix below, gRPC passed first time              |
| Data suite in the cluster              | 55 passed, 9 skipped (the Keycloak tests; the cluster's order service has no auth, as before) |
| UI smoke in the cluster, three engines | passed on Chromium, Firefox and WebKit through the shared browser server                      |
| k6 smoke, Docker and cluster           | 61 of 61 orders confirmed, 0 failed requests; every `k6_*` metric in Prometheus               |
| Grafana's p95 against k6's own         | 49.7 ms (from the histogram) against 46 ms (exact)                                            |
| GitHub Actions after the push          | CI #66 and the docs site workflow passed; the site is live                                    |
| PDF report                             | spec passed; `report:pdf` wrote the full (46 runs) and data-suite (14 runs) reports           |
| Helm                                   | `helm lint` passed; the chart now renders RabbitMQ and the gRPC port                          |

Agent evals, `qwen3:8b` (thinking off) against `qwen2.5-coder:7b` (Sprint 11), same cases and gates:

| Agent          | qwen3:8b        | qwen2.5-coder:7b | Notes                                                                              |
| -------------- | --------------- | ---------------- | ---------------------------------------------------------------------------------- |
| Triage         | 27/30, 6.0 min  | 28/30, 9.7 min   |                                                                                    |
| Flaky hunter   | 6/8, 6.3 min    | 8/8, 10.3 min    | at the 75% gate exactly                                                            |
| Accessibility  | 9/10, 3.5 min   | 9/10, 10.1 min   |                                                                                    |
| Run reporter   | 4/5, 3.5 min    | 4/5, 4.8 min     |                                                                                    |
| Test data      | 8/8, 5.0 min    | 8/8, 3.3 min     | after the fix below; the first run scored 4/8, every miss a made-up UUID           |
| Healing review | 3/3, 3.6 min    | 3/3, 2.3 min     |                                                                                    |
| Planner        | 2/2, 5.3 min    | 2/2, 5.3 min     |                                                                                    |
| Generator      | 0/1, 6.7 min    | 1/1, 3.0 min     | after the type check below; qwen3 now writes code that compiles but never signs in |
| API tester     | 11/13, 10.1 min | 11/11, 35.8 min  | one case broke the schema, one called `/orders/` with no id                        |

`qwen3:8b` with thinking off scores the same as `qwen2.5-coder:7b` on six agents, one lower on
triage, and two lower on the flaky hunter (still at its gate), and it is two to three times faster on
most. Its weak spot is writing code against an API it has only seen in examples; both changes it
prompted are to the agents, not to the evals.

Fixed on the way:

- **RabbitMQ 4 refuses transient queues that are not exclusive** (`transient_nonexcl_queues` is a
  removed feature). The suite's helper now makes durable queues and deletes them after each test.
- **A ratio panel showed "no data" instead of 0%** when nothing failed (no `condition="nonzero"`
  series exists then); the queries add `or vector(0)`.
- **The test data agent now fills ids and timestamps itself** from the seeded builder; no edge is
  about them, and a small model writes them badly. The model writes only the fields the edges are about.
- **A failed generator run now logs its real error** (the lines under "Playwright:" or "ESLint:") and
  the eval keeps the failed spec in `.aiqa/agents/rejected/` for review.

- **Generated specs are now type-checked before they run.** With the error now in the log, qwen3's
  generator failure was plain: it called `inventoryPage.sortCombobox`, `sortOption()` and
  `addToCartFirstProduct()`, none of which exist, and the run failed with a TypeError. The check now
  runs `tsc` between lint and the test run, so the model gets "Property 'sortCombobox' does not exist
  on type 'InventoryPage'" with the line; and the inventory page object is one of its examples.

Not done yet:

- **qwen3:8b still fails the generator eval.** After the type check its spec uses only real
  page-object members (`sort`, `prices()`, `card(...).addToCart`) but skips the sign-in the seed spec
  shows, so the first click times out on the login page. `qwen2.5-coder:7b` passes on the first
  attempt (3.0 min, down from 9.0). For writing specs, keep `qwen2.5-coder:7b` or use a hosted model.
- **Playwright's agents against ours** ([agents-vs-playwright.md](agents-vs-playwright.md)):
  Playwright's planner passes (23 scenarios, 44 steps, every named element on the page) and its
  generator's spec passes 3 runs in a row; ours pass the plan and the healing gate, and the spec on
  `qwen2.5-coder:7b` only. Its healer is still to run. Scoring its plan showed our plan parser did not
  read Playwright's layout (it read 0 steps); `parsePlan` now reads both.
- **The nightly cluster workflow's first run failed at the load step** with "attempt to write a
  readonly database". The Jobs write `.aiqa` (run history included) as root through the kind
  mount; the load step then records k6's summary on the runner as its own user, which cannot write to
  that file. Docker Desktop on Windows does not enforce file owners, so the laptop never showed it.
  The workflow now hands `.aiqa` back to the runner (`chown`) before recording. Checked: it has run
  green since, nightly and on request (runs #9 to #13, 29 and 30 Nov).

## Review after Phase 5 (23 Nov)

A pass over the whole repository once Phase 5 was done, for anything stale, inconsistent or loose.

Changed:

- **Lint is clean.** The four `expect-expect` warnings are gone: the custom-matcher test's helper is
  now known to the rule, two feature tests gained the assertion they lacked, and setup projects are
  exempt because they record state rather than assert it. The rule is now an error, so a test
  without an assertion fails lint.
- **Docs caught up with Phase 5.** `docs/architecture.md` has the agents, the MCP server and the web
  app; the ADR index lists 0014 to 0016; the `ai-agents` and `documentation` READMEs no longer say
  "not built yet"; the root README's package rows and agent section match what is built.
- **Eight new interview questions** (51 in all) on agent safety, agent evals, testing a chat on a
  stub model, prompt injection, MCP, component tests, testing a Keycloak sign-in, and starter
  templates. Each points at the files that answer it, which the bank's unit test checks.
- **Patch and minor updates:** `ai` 7.0.179, `@ai-sdk/openai-compatible` 3.0.94, `mongodb` 7.9.1,
  `vitest` 5.1.1, `allure-playwright` 3.15.0, `typescript-eslint` 8.73.0, `lint-staged` 17.6.2.
  The majors held back on purpose (TypeScript 7, `@types/node` 26, pnpm 12) stay held.

Run on the Windows laptop:

| Check                            | Result                                                        |
| -------------------------------- | ------------------------------------------------------------- |
| Typecheck, prettier              | passed                                                        |
| Lint                             | 0 errors, 0 warnings                                          |
| Unit tests                       | 304 passed                                                    |
| Licence gate                     | 857 packages, all allowed (1 named exception)                 |
| Docs site build                  | 36 pages, every internal link resolves                        |
| Changed feature specs (Chromium) | 17 passed, 1 skipped (the `fixme` example, skipped by design) |

`pnpm audit` still reports the same two moderate advisories (see Known gaps); the updates above do
not clear them.

## Sprint 14: docs site, project templates, web app in Kubernetes (23 Nov). Phase 5 complete

Built:

- `apps/documentation`, a Starlight site made from `docs/` (learning path, architecture, ADRs,
  coverage matrix, status). Links between docs become site links, links to code become GitHub links,
  and the build fails on any broken internal link. `.github/workflows/docs.yml` publishes it to
  GitHub Pages; CI builds it on every push.
- `packages/templates` and `aiqa new project <name> --kind ui|api|both`: a standalone Playwright
  project (page objects, fixtures, smoke tests on SauceDemo, a read-only API suite on Restful-Booker)
  pinned to this repository's Playwright and TypeScript. CI generates each kind and runs its tests.
- `aiqa heal-review` always writes `.patch` and `.md` files to `.aiqa/heal-patches`; with
  `--apply --branch` it commits the accepted fixes on a new `heal/<date>` branch. Nothing is pushed
  and no token is needed.
- The Helm chart now runs Keycloak (realm loaded from the repository's file) and the web app
  (`apps/web/Dockerfile`, Next.js standalone, port 3200 as user `node`). The web app reaches
  Keycloak by its in-cluster name while the browser uses `localhost:30180`.

Run on the Windows laptop:

| Check                         | Result                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| Typecheck, lint, prettier     | passed; 0 lint errors (the 4 old `expect-expect` warnings)                            |
| Unit tests                    | 304 passed (heal patches and branch, templates, docs sync, the issuer rewrite)        |
| Licence gate                  | 857 packages, all allowed (1 named exception)                                         |
| Docs site build (`DOCS_BASE`) | 36 pages, search index built, every internal link resolves                            |
| Generated projects            | ui 3 passed, api 3 passed, both 6 passed, each after `npm install` and `tsc --noEmit` |
| Helm                          | `helm lint` 0 failed; `helm template` renders Keycloak and the web app                |
| Web app image                 | `aiqa/web` built, 367 MB                                                              |
| Web app (`pnpm test:web`)     | 40 passed against the recreated Keycloak                                              |

The gate passes: the docs site builds with every link resolving, and each generated project passes
its own tests.

Fixed on the way:

- The generated UI tests found nothing on SauceDemo: its elements use `data-test`, not Playwright's
  default `data-testid`. The template now sets `testIdAttribute`, and a unit test checks it.
- A failed local run of a generated project stopped to serve the HTML report; the template now
  never opens it.
- Doc folder links went to GitHub instead of the site page; the site had no favicon (found by the
  link check).

Not done: the cluster has not been recreated with the new chart (`pnpm k8s:down && pnpm k8s:up`,
since kind opens its ports only when the cluster is created). The docs site is live at
https://logeshlodi.github.io/AI-QA-Platform/ (published by the docs workflow since 23 Nov).

## Sprint 13: chat and admin, and tests for AI features (22 Nov)

Built: `/chat` in the web app, answering from the platform MCP server's tools (connected in process),
streamed; `quarantine_test` as the one write, held as an approval card with a sealed ten-minute token
and carried out only by `/api/chat/approve` for a `platform-admin`; `/admin` with the model in use (key
never shown), the chat's step and time budget, a switch for chat writes, and the quarantine list. Realm:
`platform-admin` role and `qa-admin` user. ADR 0016 and learning stop 15.

Run on the Windows laptop:

| Check                         | Result                                                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Typecheck, prettier, licences | passed; 647 packages, all allowed                                                                                |
| Lint                          | 0 errors (the 4 old `expect-expect` warnings)                                                                    |
| Unit tests                    | 289 passed (24 in the web app: request limits, tool-output wrapping, settings, quarantine store, the stub model) |
| Component tests               | 53 passed: chat transcript and composer added, axe on all 27 stories                                             |
| Visual baselines              | 27 in the Playwright Linux image (8 new for the chat)                                                            |
| Web app (`pnpm test:web`)     | 40 passed against the real Keycloak and the stub model                                                           |

The gate passes: an instruction planted in a page's text (a storefront failure telling the model to
quarantine `checkout-two`) makes the stub model, scripted to obey, ask for the write; nothing is written
until a person decides, a viewer cannot approve in the page or through the API with the token, and an
admin is asked first too. The chat specs also cover streaming and Stop, the same question answered in
different words with the same facts, and the API refusing no session, another origin, non-JSON and
oversized requests.

Fixed on the way:

- The proxy redirected a signed-out API call to the sign-in page (200, HTML); API routes now bypass it
  and answer 401 themselves.
- A new Playwright request context inherits the project's signed-in state; the "no session" check now
  passes an empty one.
- `role="alert"` on a list item replaced its list role (axe `list`); the Approve button's white on the
  chart blue was just under 4.5:1, so buttons use the link blue.
- Prettier read the saved sign-in state (`playwright/.auth`); it is ignored now. axe needed more than
  30 s on the first stories with four workers on a busy laptop.

Not done: trying the chat on the real local model is manual (`AI_ENABLED=true pnpm web`, sign in as
`qa-admin`); with `qwen2.5-coder:7b` on CPU expect minutes per answer.

## Sprint 12: web dashboard, Keycloak sign-in, component tests (22 Nov)

Built: `apps/web` (Next.js 16, React 19) with overview, runs, a run's tests, trends, flaky tests, heal
audit and agent runs, read-only over the existing stores; sign-in through the stack's Keycloak (new
`web` client, code flow with PKCE, encrypted cookie session, `dashboard-viewer` role checked on every
page); `packages/dashboard` with the shared components and a story per state; ADR 0015 and learning
stop 14.

Run on the Windows laptop:

| Check                                    | Result                                                                                                                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck (root, dashboard, web)         | passed                                                                                                                                                               |
| Lint                                     | 0 errors (the 4 old `expect-expect` warnings in feature specs)                                                                                                       |
| Unit tests                               | 277 passed (12 new: session cookie, return address, roles)                                                                                                           |
| Prettier, licence gate                   | passed; 647 packages, all allowed                                                                                                                                    |
| Component tests (`pnpm test:components`) | 38 passed: behaviour, keyboard, axe on all 19 stories light and dark                                                                                                 |
| Visual baselines                         | 19 made in the Playwright Linux image (`dashboard-snapshots`)                                                                                                        |
| Web app (`pnpm test:web`)                | 24 passed against the real Keycloak: sign-in and out, no-role page, open redirect, changed cookie, expired sign-in, headers, every page's numbers, axe on every page |

The gate (end-to-end, component, accessibility and visual specs) passes locally; the visual
comparison and both new jobs run in CI on the next push.

Fixed on the way:

- The web app first used port 3000, which the stack's Grafana already serves, and Grafana also
  answers `/healthz`: Playwright reused it and tested Grafana. The app is on 3200 now, and its
  Playwright config never reuses a running server, so a clash fails loudly.
- Next.js pulls in `sharp`, whose libvips binaries are LGPL-3.0 and failed the licence gate. The app
  has no images to optimise: `sharp` is not installed (`ignoredOptionalDependencies`) and images are
  unoptimised.
- Keycloak serves its login form again from `login-actions/authenticate` after a wrong password;
  Next.js keeps an empty `role=alert` route announcer on every page; axe needed more than 30 s on the
  first pages with four workers on a busy laptop. Specs adjusted for each.
- The realm only imports into a fresh Keycloak container: after the realm file changes, run
  `docker compose -f infrastructure/docker/stack.compose.yml up -d --force-recreate keycloak`.

Done: the three placeholder folders (`apps/web-dashboard`, `apps/ai-chat`, `apps/admin`) were removed
(decision 3: one app with three areas).

## Sprint 11: five more agents and live evals for all nine (20 to 22 Nov)

Run on the Windows laptop, `qwen2.5-coder:7b` on CPU through Ollama (`AI_ENABLED=true pnpm aiqa agents eval <agent> --record`).

| Agent          | What the eval measures                                                    | Score        | Gate        | Time     |
| -------------- | ------------------------------------------------------------------------- | ------------ | ----------- | -------- |
| Triage         | 30 recorded failures labelled product, test, flaky or environment         | 28/30 (93%)  | 80%, passed | 9.7 min  |
| Flaky hunter   | Likely cause of 8 flaky tests from their errors                           | 8/8 (100%)   | 75%, passed | 10.3 min |
| Accessibility  | Priority of 10 axe findings by what users cannot do                       | 9/10 (90%)   | 80%, passed | 10.1 min |
| Run reporter   | 5 summaries with every number in the facts and every failure named        | 4/5 (80%)    | 80%, passed | 4.8 min  |
| Test data      | Model-proposed edge-case records that pass their schema                   | 8/8 (100%)   | 80%, passed | 5.7 min  |
| Healing review | Pull-request descriptions that name the locator and its new form          | 3/3 (100%)   | 80%, passed | 2.3 min  |
| Planner        | Plans for 2 SauceDemo pages that name only elements on the page           | 2/2 (100%)   | 80%, passed | 5.3 min  |
| Generator      | Scenario 1 of the inventory plan passes 3 runs in a row                   | 1/1          | passed      | 9.0 min  |
| API tester     | Model-proposed cases the OpenAPI document allows, every operation covered | 11/11 (100%) | 80%, passed | 35.8 min |

The misses: Triage as in Sprint 9; Accessibility ranked `link-name` fix-soon where the label says
fix-now; Run reporter's "site down" summary was rejected and replaced by the template. The API tester
first timed out twice at 15 minutes (0/4) and then scored 7/11 before the fixes below; after them it
scored 11/11.

Fixed on the way:

- `--record` opened the run history read-only and could not save; it now uses the reporter's writable
  store. Planner and Generator scores are recorded (suite `agents`); the others' are in
  `.aiqa/agents/eval-*.log`.
- The API tester asked for every operation's cases in one answer, which a CPU model could not
  finish in 15 minutes. It now asks once per operation for two or three cases, and `body` is required
  in the answer for operations that take one (left optional, the model sent PUTs without a body).
- Saving the API tester's scores failed because two model cases shared a name and the run history
  keys results by test id; ids now carry the operation and a counter for repeats. Its 11/11 is in
  `.aiqa/s11b/eval-api-tester.log`, not yet in the run history.
- Starting the stack on a busy laptop failed three ways, each fixed in `stack.compose.yml`: Keycloak
  gets a 300 s start period, Kafka's health check 30 s and a 180 s start period, and the order service
  `restart: on-failure:5` when it cannot join its consumer group right after Kafka turns healthy.
- The kind cluster was stopped to free about three CPU cores; `docker start aiqa-control-plane` brings
  it back unchanged.

## Sprint 10: Planner, Generator and Healing review agents (20 Nov)

Run on the Windows laptop, `qwen2.5-coder:7b` on CPU through Ollama, against SauceDemo.

| Check                                                                          | Result                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Healing review, end to end (`pnpm test:ui tests/healing`)                      | 10 passed, 1 skipped (the model tie-break, AI off). New: a real heal event becomes a page-object patch, the patch applies, and the patched page object clicks the button on the changed page. **Gate, second half: passed** |
| Planner (`aiqa agents plan inventory --path /inventory.html --logged-in`)      | `specs/inventory.plan.md`, 3 scenarios, 9 min 36 s. Scenarios 1 and 2 are sound; scenario 3 is labelled negative but is not one                                                                                             |
| Generator, first run                                                           | Failed both attempts on the same two mistakes: the fixtures import one folder too shallow, and quote marks inside step titles. Moved out of `tests/` as designed                                                            |
| Generator, after adding `repairSpec` (plain-code fixes for those two mistakes) | `tests/generated/main-happy-path.spec.ts` lint-clean and **passed 3 runs in a row on the first attempt**, 6 min 16 s. **Gate, first half: passed**                                                                          |
| Unit tests                                                                     | All pass (33 in `ai-agents`, 42 in `self-healing-engine`, among them the heal-store migration and patch rules)                                                                                                              |
| Type-check, lint, Prettier                                                     | Clean; lint 0 errors, the same 4 warnings                                                                                                                                                                                   |

Review note on the generated spec: its second step says "add the first product" but adds the backpack,
which is not first after sorting by price. The assertion still holds; a reviewer should rename the step
or change the product. Playwright's own planner, generator and healer were not run: they need Claude
Code and your go-ahead (see `docs/learning/11-test-agents.md`).

## Sprint 9: agent runtime, Triage agent, MCP server (20 Nov)

Run on the Windows laptop, local model `qwen2.5-coder:7b` on CPU through Ollama.

| Check                                                              | Result                                                                                                                                                                  |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests (`pnpm test:unit`)                                      | 227 passed (27 new: runtime budget, approval, tool errors, schema failure, model choice, run log, triage rules and context, the MCP server through an in-memory client) |
| Triage eval, rules then model (`AI_ENABLED=true pnpm agents:eval`) | **28 of 30 (93%), gate 80% passed**, 8 min 45 s. Rules placed 23 of 23 correctly; the model placed 5 of 7, about 150 s each, without calling a tool                     |
| Triage eval, rules only (`pnpm aiqa agents eval triage`)           | 23 of 30 (77%): every rule answer right, 7 left as "unknown"                                                                                                            |
| MCP server over stdio (`pnpm mcp:smoke`)                           | 7 tools listed; `list_runs`, `make_test_data` and `triage_failures` answered from the laptop's run history, started with the same command `.mcp.json` gives Claude Code |
| Type-check, lint, Prettier                                         | Clean; lint 0 errors, the same 4 warnings                                                                                                                               |

The model's two misses: it called "target page closed" (a missing `await` in the test) an environment
problem, and an HTML page returned instead of JSON a test bug. Both are in `src/triage/cases.ts`.

Open: the 30 eval labels are mine; review them, since the gate is meant to match your judgement. Not
yet checked from inside Claude Code itself, and not yet measured with `qwen3:8b` or a hosted model.

## Learning sprint (20 Nov)

Run on the Windows laptop.

| Check                                          | Result                                                                                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Lab solutions (`pnpm test:labs`)               | 13 passed (labs 01 to 07 against the public practice sites, lab 08 on local keys)                                            |
| Lab exercises (`pnpm lab 01` to `pnpm lab 08`) | Each failed for the reason its README gives; lab 08 failed exactly its three attack cases (tampered, `alg: none`, wrong key) |
| Question bank and quiz (`pnpm test:unit`)      | 200 passed (11 new): every path an answer cites exists, every lab it names exists, seeded selection repeats                  |
| `pnpm aiqa quiz --coverage`                    | 43 questions, at least three on each of the 11 topics                                                                        |
| Type-check, lint, Prettier                     | Clean; lint still 0 errors and the same 4 warnings                                                                           |

One lab changed after it ran. Lab 04 was written as "the test that cannot fail", but Playwright 1.65
fails an unawaited assertion with "Test ended". The lab now teaches reading that message, and why an
unawaited assertion inside a helper can still pass.

## Security sprint (20 Nov)

All run on the Windows laptop with the Docker stack, now including Keycloak 26.7.

| Check                                                     | Result                                                                                                                                                                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm security:licences`                                  | 580 packages, all on the open-source allow-list except one named exception: `sentry` (FSL-1.1, source-available), pulled in by Lighthouse                                                                                       |
| `pnpm security:audit`                                     | No high or critical advisories; the two known moderate ones (glob through Allure, minimatch through typescript-eslint)                                                                                                          |
| `pnpm security:osv` (OSV-Scanner 2.5.1)                   | 703 packages, no issues; the same two findings filtered by `osv-scanner.toml`, with reasons, until 20 Feb 2027                                                                                                                  |
| Auth unit tests (`apps/order-service/tests/auth.test.ts`) | 11 passed, including alg `none`, algorithm confusion (HS256 keyed with the public key) and a token edited after signing                                                                                                         |
| Auth spec against Keycloak (`tests/http/auth.spec.ts`)    | 9 passed with real tokens: 201/200 with the role, 401 with no token (bare challenge), Basic credentials, garbage, wrong audience, expiry, tampered claims and `alg: none`; 403 without the role                                 |
| Data suites (`pnpm test:data`)                            | 51 passed (37 before: 9 auth, 4 limits, 1 headers)                                                                                                                                                                              |
| Pact (`pnpm test:contract`)                               | 7 consumer tests; provider check passed with a real token swapped in for the pact's example                                                                                                                                     |
| `pnpm security:zap` (authenticated)                       | Run 1: 159 requests, 118 rules passed, no injection findings, 3 warnings (one a real bug). Run 2: the header warnings gone, a second 500 found. Run 3, after both fixes: 160 requests, 120 rules passed, 0 warnings, 0 failures |

What the ZAP scan found:

1. **A 500 on `PUT /products/{sku}`.** Prices and stock above 2,147,483,647 (Postgres INTEGER) passed
   validation and failed in the database. The 500 also echoed the database's error message.
2. **The same gap on the Kafka path was worse.** An order with such a price was accepted over HTTP
   (202), then failed inside the consumer, which stops the service without committing the message. On
   restart it read the same message and stopped again: one anonymous `POST /orders` took order
   processing down. Reproduced on the stack before the fix.
3. **Two missing hardening headers**, `X-Content-Type-Options` and `Cross-Origin-Resource-Policy`.
4. **The re-scan found a second 500**: a NUL character (0x00) in a product name, which Postgres text
   cannot store. The new error logging named it at once (`invalid byte sequence for encoding "UTF8"`).
   A NUL in an order line's SKU would have stopped the Kafka path the same way as item 2.

Fixed: every amount is capped at the column's range in the zod contract, product names refuse control
characters (and stop at 200 characters), order-line SKUs follow the same pattern as the URL (so a bad value gets 400 over HTTP and goes to
the dead-letter topic over Kafka), 500s say "internal error" and log the real
message, and every response carries `nosniff` and `same-origin`. After the rebuild the service
recovered by itself: the stuck order went to the dead-letter topic and the partition carried on.
`tests/http/limits.spec.ts` keeps it fixed, including an order queued behind the bad one on the same
partition, which must still be confirmed.

Still true by design: any other error that a message causes every time (not a validation error)
still stops its partition rather than skip the message. Sending such messages to the dead-letter topic
needs a rule for telling permanent errors from passing ones; not built.

## Contracts and clean-up sprint (20 Nov)

All run on the Windows laptop, Node 24.22.3, Docker Desktop.

| Check                                                             | Result                                                                                                                                                                |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Order service unit tests (`apps/order-service/tests/api.test.ts`) | The generated document is valid OpenAPI 3.1 and lists every route; its schemas reject a wrong status, a bad uuid, empty lines and a missing field                     |
| Data suites with the OpenAPI checks (`pnpm test:data`)            | 37 passed (30 before, 7 new): every response the HTTP API can give matched the document the running service publishes, and a deliberately wrong check failed          |
| Pact consumer tests                                               | 7 passed: 5 storefront HTTP interactions, 2 notifications Kafka events                                                                                                |
| Pact provider check (`pnpm test:contract`)                        | Every interaction verified against the running service and the service's event builders; passed again on a second run (the fixed order ids are handled as duplicates) |
| The provider check can fail                                       | With `totalCents` published as a string, the message check failed with `$.totalCents -> Expected '2500' (String) to be an integer`                                    |
| Type-check, lint, format, unit tests                              | Clean; 0 errors and the same 4 warnings; formatted; 173 unit tests passed                                                                                             |
| GitHub Actions run #38                                            | Every job green, including Chrome and Edge, Lighthouse and visual, which had not been confirmed before                                                                |

Clean-up: the stale copy of the workflow in `infrastructure/github-actions/` is replaced by a README
that points to `.github/workflows`; the README has a roadmap; `docs/architecture.md` and eleven
decision records in `docs/adr/` explain the design.

One thing to know: Pact's native core reports anonymous usage unless `PACT_DO_NOT_TRACK=true`, and
its `@scarf/scarf` dependency has an install script that reports installs. The first is set in the
Vitest config and the CI job; the second is in `ignoredBuiltDependencies`, so pnpm never runs it.

## Kubernetes and monitoring sprint (20 Nov)

All run on the Windows laptop: Docker Desktop (WSL 2, cgroup v1), kind 0.33 (Kubernetes 1.37),
Helm 4.3, kubectl 1.36.

| Check                                               | Result                                                                                                                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm k8s:up`                                       | Cluster created, both images built and loaded, chart installed; all 11 pods ready                                                                                            |
| `pnpm k8s:test data`                                | 30 passed, inside the cluster                                                                                                                                                |
| `pnpm k8s:test ui` (Chromium on the browser server) | First run 112 passed, 4 failed (service-worker specs, see below). After the fix: 116 passed, 2 skipped on purpose                                                            |
| `pnpm k8s:test load smoke`                          | 120 of 120 checks, 60 orders all confirmed, end-to-end p95 35 ms; recorded in the run history                                                                                |
| Test results in Prometheus                          | `aiqa_run_pass_rate` present for `data`, `ui` and `load` (100 each)                                                                                                          |
| Traces in Tempo                                     | One trace per order: `POST`, then `orders.placed process` (Kafka consumer, parent taken from the message headers), the Postgres transaction and the two MongoDB audit writes |
| Logs in Loki                                        | Every pod's logs, labelled `app`, `pod`, `container`, `suite`                                                                                                                |
| Tempo service graph                                 | `traces_service_graph_request_total` in Prometheus                                                                                                                           |
| Grafana "Test runs" dashboard                       | Provisioned and loading its nine panels                                                                                                                                      |
| Type-check, lint, format, unit tests                | Clean; 0 errors and the same 4 warnings; formatted; 168 unit tests passed                                                                                                    |
| Docker stack config after the files moved           | `docker compose config` valid; every mounted file found                                                                                                                      |

What came up:

1. **kind would not start on this laptop.** Docker Desktop's WSL 2 kernel still uses cgroup v1, and
   the kubelet in Kubernetes 1.35 and later refuses cgroup v1 by default. `pnpm k8s:up` detects
   it and sets `failCgroupV1: false` for the kind node, with a warning. The lasting fix is to move
   WSL to cgroup v2 (`infrastructure/kubernetes/README.md` shows how); that is a Windows setting,
   left to the owner of the machine.
2. **Specs that start their own local server failed on the remote browser.** The service-worker
   specs serve a page on `127.0.0.1` inside the test Job, but the browser runs in another pod, where
   that address is the browser's own. `connectOptions.exposeNetwork: '<loopback>'` makes Playwright
   tunnel the browser's localhost traffic back to the test runner, and all four passed.
3. **Helm mangled Windows paths in `--set-file`** (backslashes are escapes in `--set` values), so
   the k6 script was not found. The script path now goes in with forward slashes.
4. **OpenTelemetry JS 3 replaced `sdk-trace-node`** with `@opentelemetry/sdk-trace`, and
   `BatchSpanProcessor` now takes an options object (`{ exporter }`). The type-check caught it.

## Performance sprint (19 to 20 Nov)

All run on the Windows laptop, Node 24.22.3, Docker Desktop.

| Check                                                   | Result                                                                                                                                              |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:perf` (6 specs, Chromium, one at a time)     | Passed in both runs with the final budgets (after three measuring runs). Login LCP 324 to 404 ms; INP 24 to 32 ms; slow-phone LCP 2,044 to 2,184 ms |
| Page-weight budget                                      | Identical in every run once images had loaded: 10 requests, 730 KB decoded, 550 KB of it scripts                                                    |
| Memory-leak check                                       | 4.2 to 4.3 KB per round, steady; budget 8 KB                                                                                                        |
| Data suites with the new HTTP API and concurrency specs | 30 passed (24 before, 5 for `POST /orders` and `PUT /products/:sku`, 1 for concurrent orders)                                                       |
| `pnpm perf:load smoke`                                  | Every threshold held: 60 orders, all confirmed, end-to-end p95 33 ms                                                                                |
| `pnpm perf:load load` (20 orders a second)              | Every threshold held: 3,360 orders, all confirmed, 0 failed requests, both endpoints about 4 ms at p95                                              |
| `pnpm perf:load stress` (to 150 a second)               | First run: thresholds crossed (see below). After the two fixes below: every threshold held                                                          |
| `aiqa perf`, dashboard section                          | Trends and verdicts from the recorded runs                                                                                                          |

What the stress runs found, in order:

1. **The first run measured mostly the load test.** It showed about 35 orders a second confirmed,
   end-to-end p95 32.5 s and 80% confirmed, but the script polled every 25 ms: 1,600 reads a second
   against the service's five Postgres connections. With polling that backs off, the same service
   peaked at 99 orders a second (Prometheus `orders_processed_total`), confirmed all 13,733 orders,
   and crossed only the end-to-end threshold (p95 7.54 s, 2,316 orders dropped).
2. **The service handled Kafka messages one at a time.** It now handles its three partitions in
   parallel, one message at a time within each, so everything about one order stays in order
   (`apps/order-service/src/partitions.ts`, unit-tested). Offsets are committed after handling, at
   most once a second per partition, instead of automatically on read.
3. **That exposed a deadlock**, which stopped the service in its first parallel stress run: two
   orders reserving the same products in opposite line order. Stock is now reserved in SKU order,
   and a transaction Postgres aborts as a deadlock victim is retried up to three times
   (`order_transaction_retries_total`; zero in every run since). `tests/flows/concurrency.spec.ts`
   places 60 orders with crossed product order at once: it failed 3 of 3 runs on the deadlocking
   build and passes 5 of 5 on the fixed one.

| Stress profile, same script and laptop | One message at a time | Partitions in parallel |
| -------------------------------------- | --------------------- | ---------------------- |
| Peak orders handled a second           | 99                    | 132                    |
| Orders completed                       | 13,733                | 15,817                 |
| Order end-to-end p95                   | 7.54 s                | 1.31 s                 |
| Orders k6 had to drop                  | 2,316                 | 233                    |
| Thresholds                             | end-to-end crossed    | all held               |

The stress profile offers at most 150 orders a second, so 132 is not the new ceiling, only what this
run needed. `PARALLEL_PARTITIONS=false` brings back the old behaviour to compare.

Corrections made on the way:

- **Web Vitals came back empty at first.** Playwright runs each init script in its own scope, so the
  library's top-level `var webVitals` never reached `window`. The injected script now assigns it.
- **The first leak check read 22.5 KB per round on TodoMVC.** A probe showed growth front-loaded and
  the same with plain in-page events (439 KB over 20 rounds, 157 KB over the next 40): warm-up, not a
  leak. The check now warms up for 20 rounds and measures 40.
- **Page weight varied from 4 to 10 requests** because product images arrive after the load event.
  The spec now waits until every image has loaded.
- **The k6 script measured its own polling.** Polling every 100 ms reported a 121 ms p95 for orders
  that took about 30 ms; polling every 25 ms then sent 1,600 reads a second in the stress run and
  slowed the endpoint it was timing. It now starts at 25 ms and backs off to 500 ms.
- **One stress reading was negative** (-3.97 s): Docker's virtual machine clock went backwards under
  load. Such readings are now counted (`clock_jumps`) instead of averaged in.
- **A verdict on one earlier run is noise.** The trend analysis waits for 3 earlier runs.
- **Grafana 13 read dashboard files only at start-up** here; the provisioning now rescans every 10 s.
- **The first GitHub run failed the slow-phone spec: "lcp_ms: not measured".** Reproduced in the
  project's Linux image limited to 2 CPUs (2 failures in 22 runs, the unthrottled login page too):
  the library's LCP report had not arrived when the page was told it was hidden. `collectWebVitals`
  now waits up to 5 s for it, then lets the final reports run. No "not measured" in the next 42 runs.
- **The same runs showed the slow-phone budget was set from laptop numbers.** With the CPU slowed 4x,
  LCP was 2.0 to 2.2 s on the laptop but 2.0 to 3.6 s on 2-CPU Linux. The budget is now Google's
  "poor" line (4 s), as for the other pages, and FCP is recorded without a budget. INP is likewise held
  to "not poor": one interaction in twenty passed 200 ms on 2 CPUs.

On GitHub Actions the first run passed the `load` job (k6 smoke) and failed `perf` as described below.
Not yet seen: both Azure pipelines' new jobs and the Jenkins `RUN_PERF` / `LOAD_PROFILE` parameters.

## Clean-up sprint (19 Nov)

- **Node 24 LTS** (24.22.3) on the laptop, in CI (`.nvmrc`) and in the order-service image. `engines`
  now asks for Node 22.22+ or 24.6+. On Node 24 the SQLite stores work and their tests run; API (18),
  UI (141 passed, 2 skipped on purpose), unit (135) and data (24) suites all pass.
- **kafkajs replaced by `@platformatic/kafka`** 2.17 (maintained, pure TypeScript, Apache-2.0) in the
  order service and the test bus. The topics spec no longer reaches into the client library: `KafkaBus`
  gained `collect`, `partitionCounts`, `createTopic` and `deleteTopic`, so a future swap really is one
  file. The library's README lists Kafka 3.5 to 4.2 as tested; all 24 data tests pass against the stack's
  Kafka 4.3.2, on the host (18.1 s, was 25.6 s) and in the `stack:test` container (12.3 s).
- **The order service stops cleanly.** It ran under `pnpm start`, and a normal `docker stop` was
  reported as exit code 1 by the pnpm and tsx wrappers. The image now runs `node --import tsx` directly
  and exits 0.
- **GitHub Actions run #34 was green in every job**, including `data`, `branded`, `lighthouse` and
  `visual`. Run #33 failed only in `api` and the same code passed in #34: a live Restful-Booker blip.
- **Jenkins** runs the project on the laptop (job `AI-QA-Platform`, `infrastructure/jenkins/Jenkinsfile.windows`):
  build #2 passed install, quality, API and the 24 data tests; build #1 passed the 143-test UI suite.
- The `kubernetes` and `monitoring` READMEs now say what is built and what is planned.

## CI fixes on 19 Nov

- **Chrome and Edge smoke jobs failed** on `main` and on every Dependabot pull request: the job
  installed only Chrome or Edge, but the setup and login projects that run first use Playwright's
  bundled Chromium. Both are installed now.
- **The Playwright 1.65.1 pull request also failed the visual job**, which runs in the `v1.65.0`
  image whose browsers belong to 1.65.0. Every job, the Dockerfile, and the Azure DevOps and Jenkins
  shards now install browsers for the installed Playwright version, and the quality job warns
  (`scripts/check-playwright-image.mjs`) when an image tag lags behind.
- **The data job's summary step failed** (`EACCES: mkdir .aiqa/history/runs`): the test container
  runs as root, so the history it wrote was root-owned, and the reader, failing to open it, tried to
  create a new store. Readers now open history read-only and never create anything; the run store
  no longer uses SQLite's WAL mode (WAL databases cannot be read without write access); the job hands
  the files back to the runner user; summary steps can no longer fail a job. Reproduced and checked
  as a non-root user in the Linux workspace.
- Seen green on GitHub in run #34.

## Not run yet

- **The Playwright test agents** are initialised (`.claude/agents`, `.mcp.json`, `tests/seed.spec.ts`,
  which passes) and the comparison with ours is ready (`docs/agents-vs-playwright.md`,
  `pnpm aiqa agents compare`). Our side has run; theirs needs a person in Claude Code.
- **Firefox and WebKit run journeys and smoke only**; the labs run on Chromium by design.

## Known gaps and honest notes

- **pnpm links fail intermittently on the laptop** ("EPERM: operation not permitted, symlink"), with
  pnpm 10 as well as 12, and with Defender real-time protection off. Likely cause, not proven: VS Code
  was running a Playwright test server and an ESLint bridge out of this `node_modules`, holding files
  open while pnpm relinked them. Retrying gets through: `scripts/install-windows.ps1` retries
  `pnpm install` and creates any link pnpm names (it needed 5 attempts for the Playwright 1.65.1
  update). Closing VS Code before an install is worth trying first.
- **Kafka 4.3 is newer than `@platformatic/kafka` lists as tested** (3.5 to 4.2). Every data test
  passes against 4.3.2, and a GitHub job runs them against 4.2.2 as well; if a broker update breaks
  something, set `KAFKA_VERSION=4.2.2` (the compose file reads it).

- **The model is slow on this CPU**: about 40 seconds per call with `qwen2.5-coder:7b`. Raise
  `OLLAMA_TIMEOUT_MS` on slower machines. AI stays off by default and every AI task has a fallback.
- **`pnpm audit` is clean through overrides** (`glob`, `minimatch`, `qs` in `pnpm-workspace.yaml`).
  Drop each once the tool that pulls it in (Allure, Stryker, ESLint, `typed-rest-client`) catches up.
- **`_react=` and `_vue=` selectors do not work in Playwright 1.65** (the engines are gone), so that row
  of the plan cannot be built. Legacy layout selectors are covered instead.
- **A new shell on the laptop still starts Node 23.3** (nvm's default there), so a command run by
  hand outside the pipelines can fail in ways CI never shows (`pnpm audit` did on 30 Nov). The
  pipelines pin Node 24; `nvm use 24.22.3` in the shell, or making it nvm's default, matches them.
- **Node 23.3 is no longer supported here.** Its `node:sqlite` needs a flag (the stores fall back to
  JSON files), it is outside what Vitest 5 and ESLint 10 support, and `@platformatic/kafka` needs
  22.22+ or 24.6+. Use Node 24 LTS (`nvm use 24.22.3` on the laptop).
- **The cluster keeps no data.** Postgres, MongoDB, Kafka, Prometheus, Loki and Tempo use
  `emptyDir`, so `pnpm k8s:down` (or a pod restart) starts them empty. Test reports and k6
  summaries are kept: they are written to `.aiqa/k8s/` on the laptop through a kind mount.
- **k6's live percentiles in Grafana are estimates.** Over OpenTelemetry a trend arrives as a histogram
  with fixed buckets, so a p95 is placed within its bucket (49.7 ms in Grafana against k6's exact 46 ms
  in one smoke run). The run history records k6's exact summary.
- **The browser performance specs measure public sites over the internet.** Their timing budgets are
  Google's "poor" thresholds, not "good", so a slow connection does not fail them; the trends catch drift.
- **The project carries pnpm as a dev dependency** (corepack failed on Node 23.3); `npx pnpm ...` works
  on any Node.
- **`tslib` sits in the root `package.json`** because pnpm on the Windows laptop did not link it for
  Lighthouse's `intl-messageformat`. Lighthouse runs as a child process for the same module-loading reason.
- **Lighthouse score floors are deliberately low.** Raise them with `LH_MIN_*` as the app improves.
- **Two specs use a local page instead of a live site:** `getByTitle` (no demo target has a stable
  `title`) and the right-click test (The Internet's context-menu box did not become actionable).
  The service-worker, lock and legacy-layout specs are local by design.
- **Run history is per machine.** Locally it lives in `.aiqa/history`; on CI each job keeps its own in
  the Actions cache (`api` and `ui`), so the CI dashboards show one suite each and start empty on a new
  branch until its first run (they fall back to `main`'s history).
- **Dependabot majors held back on purpose.** TypeScript 7 breaks typescript-eslint (it supports up to
  6.0), `@types/node` should match Node 22, and pnpm 12 fails with "Access is denied" creating links
  on the Windows laptop where pnpm 10 works. All three were pinned back after Dependabot merged them,
  and `.github/dependabot.yml` now skips those majors. pnpm 12 may work with Windows Developer Mode on;
  not tried. The old dependency folders from that attempt are in `_to_delete/` (git-ignored), to delete by hand.

## Differences from the Phase 1 plan

- Dropped from the catalog because the working core did not need them:
  `playwright-lighthouse` (replaced by calling `lighthouse` directly), `graphql-request` (Playwright's request context is used instead),
  the `ollama` client (plain `fetch`), `better-sqlite3` (Node's built-in driver), `pino-pretty`,
  `eslint-plugin-boundaries` (ESLint's built-in `no-restricted-imports` enforces the same rule),
  `license-checker` (`pnpm licenses list`).
- Added: `pnpm` as a dev dependency.
- All five AI tasks are built. Locator generation picks from the elements in the page's aria snapshot,
  so it cannot invent a selector.
- Added for Sprints 6 to 8: `@aiqa/reporting-engine`, `test-data-engine`, `cli`, `data-framework`, `apps/order-service`;
  `pg`, `mongodb`, `kafkajs` (replaced by `@platformatic/kafka` on 19 Nov), OpenTelemetry metrics with the Prometheus exporter, `commander`, `tsx`.
  The plan's `testcontainers` was not used: the stack is Docker Compose, which CI runners and the
  laptop already have, and one stack serves every suite.
- Added later: `lighthouse`, `cross-env`, `tslib`, the `lighthouse` and branded browser projects,
  a `snapshots` Docker service, Dependabot config, and the `branded`, `lighthouse` and `visual` CI jobs.
