# Docker 2: Compose, volumes, networks and registries

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Images, containers and Dockerfiles](01-images-containers-dockerfiles.md)
- **Learning objectives:** by the end you can
  - start a whole test environment with Docker Compose, in the right order, and know when it is ready;
  - keep data with volumes, and let containers find each other on a network;
  - tag, push and pull images through a registry, and know why images are signed.

## Concept: Docker Compose

### What it is

**Docker Compose** starts several containers from one [YAML](../../glossary.md#yaml) file. Each **service** names an image (or a
`build`), its environment, ports and settings. `depends_on` with `condition: service_healthy` waits for
another service's **health check** to pass. **Profiles** keep optional services out unless asked for.

### Why we need it

An order service needs Postgres, MongoDB, Kafka and more before a test can run. Starting them by hand,
in order, with the right settings, is slow and easy to get wrong. One Compose file does it the same way
for everyone, and for [CI](../../glossary.md#ci).

### Simple explanation

```yaml
name: aiqa-stack
services:
  postgres:
    image: postgres:17-alpine
    environment: { POSTGRES_USER: aiqa, POSTGRES_PASSWORD: aiqa, POSTGRES_DB: shop }
    ports: ['5432:5432']
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U aiqa -d shop']
      interval: 3s
      retries: 20

  order-service:
    build: { context: ../.., dockerfile: apps/order-service/Dockerfile }
    restart: unless-stopped
    environment: { DATABASE_URL: postgres://aiqa:aiqa@toxiproxy:15432/shop }
    depends_on:
      postgres: { condition: service_healthy } # wait until pg_isready passes

  data-tests:
    profiles: [test] # only with --profile test
    build: { context: ../.., dockerfile: infrastructure/docker/Dockerfile }
    command: pnpm test:data
```

```bash
docker compose -f infrastructure/docker/stack.compose.yml up -d --build --wait   # start, wait for healthy
docker compose -f infrastructure/docker/stack.compose.yml ps                     # states and health
docker compose -f infrastructure/docker/stack.compose.yml logs order-service     # one service's log
docker compose -f infrastructure/docker/stack.compose.yml down -v                # stop, delete data
```

### Analogy

A stage manager's run sheet: lights on first, then sound checked, then the actors come on, and the
show starts only when each one says "ready". The health checks are those "ready" calls.

### Diagram

```mermaid
flowchart LR
  PG[postgres: healthy?] --> TP[toxiproxy]
  MG[mongo: healthy?] --> TP
  KF[kafka: healthy?] --> OS[order-service]
  KC[keycloak: healthy?] --> OS
  RB[rabbitmq: healthy?] --> OS
  TP --> OS
  OS --> ED["edge: TLS in front"]
  OS --> TS["data-tests (profile test)"]
```

### Real-world example

A team's Compose file used `depends_on` without conditions. The service started while Postgres was
still initialising, crashed, and tests failed one run in five. Health checks and `service_healthy`
made start-up wait for "ready", not just "started".

### Enterprise and production example

Teams keep one Compose file per test environment, with a health check on every dependency. Optional parts
(load tools, observability) sit behind profiles, and one command that starts it and reports which service
did not come up, with its log.

### In this repository

- `infrastructure/docker/stack.compose.yml`: the system the data and messaging suites test, plus its
  observability (Prometheus, Grafana, Loki, Jaeger); health checks on every database and broker.
- `pnpm stack:up` runs `scripts/stack.mjs`: like `up --wait`, but it prints each unhealthy container's
  last log lines and tries once more without rebuilding. `pnpm stack:test` builds, starts, runs the data
  suites in a container (`--profile test`) and stops, with the suites' [exit code](../../glossary.md#exit-code).
- The order service has `restart: unless-stopped`, because Kafka's group coordinator may not be ready
  right after Kafka turns healthy; the comment in the file says so.

### When to use it and when not to

- Compose for a test environment of several services on one machine or one CI job.
- Profiles for parts only some runs need.
- Not for [production](../../glossary.md#production) clusters across many machines (that is Kubernetes, the next course).

### Advantages and disadvantages

| Advantages                                            | Disadvantages                                          |
| ----------------------------------------------------- | ------------------------------------------------------ |
| One command for a whole environment, the same for all | One machine only; heavy stacks need a lot of memory    |
| Health checks make "ready" explicit                   | Start-up order problems still need retries or restarts |

### Common mistakes

1. `depends_on` without a health condition.
2. A health check that only tests "the port is open", not "the service works".
3. Forgetting `down -v`, so yesterday's data changes today's results.

### Best practices

- A health check on every dependency; the test service waits for them.
- Comment every non-obvious setting with why.

### Production recommendations

Pin every image and give the stack a fixed project name. Print logs of unhealthy services on CI before
the stack is stopped, and keep secrets in a `.env` file that is never committed.

### Told three ways

- **To a junior engineer:** one file starts every service your tests need, in order.
- **To a senior engineer:** services with health checks, `service_healthy` dependencies, profiles for
  optional parts, a start script that prints unhealthy logs and retries once.
- **In an interview:** "Our data suites run against a Compose stack: Postgres, MongoDB, Kafka, RabbitMQ
  and Keycloak behind health checks, and the order service waiting for them. A start script reports
  any container that does not come up, with its log, and a test profile runs the suites in a container."

### Questions

- **Interview:** `depends_on` alone or with `service_healthy`?
  <details><summary>Answer</summary>With `service_healthy`, so the dependent waits for ready, not just started.</details>
- **Coding:** Start only the services needed, then run the test profile.
  <details><summary>Answer</summary>`docker compose -f … --profile test up --build --abort-on-container-exit --exit-code-from data-tests`</details>
- **Scenario:** The order service crashes right after Kafka turns healthy. What does this [repository](../../glossary.md#repository) do?
  <details><summary>Answer</summary>`restart: unless-stopped`, and `stack:up` tries once more.</details>

## Concept: volumes and networks

### What it is

A container's file system disappears with it. A **volume** keeps data outside the container: a
**named volume** managed by Docker, or a **bind mount** that maps a folder on your machine into the
container. A **network** connects containers: on a Compose project's default network, each service is
reachable by its service name, such as `postgres:5432`.

### Why we need it

Test reports written inside a container must come back to your folder. Containers must talk to each
other: the order service to Postgres, the test container to the order service. And sometimes data must
survive a restart, or must not.

### Simple explanation

```yaml
services:
  tests:
    volumes:
      # bind mount: the container's report folder is your folder
      - ../../packages/playwright-framework/playwright-report:/work/packages/playwright-framework/playwright-report

  data-tests:
    environment:
      # inside the network, services are found by name, not by localhost
      DATABASE_URL: postgres://aiqa:aiqa@postgres:5432/shop
      ORDER_SERVICE_URL: http://order-service:8080
```

From your machine you reach a published port on `localhost:5432`; from another container on the network
you use `postgres:5432`. `localhost` inside a container means that container itself.

### Analogy

A volume is a locker outside the changing room: you change rooms, the locker keeps your things. The
network is the office's internal phone list: call "postgres", not the building's outside number.

### Diagram

```mermaid
flowchart TB
  subgraph net ["aiqa-stack default network"]
    DT[data-tests] -- "postgres:5432" --> PG[postgres]
    DT -- "order-service:8080" --> OS[order-service]
    OS -- "toxiproxy:15432" --> TP[toxiproxy] --> PG
  end
  YOU[your machine] -- "localhost:5432 (published port)" --> PG
  T[tests container] -- bind mount --> RF[your playwright-report folder]
```

### Real-world example

A test container was configured with `DATABASE_URL=localhost:5432` because that worked from the laptop.
Inside the container, `localhost` was the test container itself, so every test failed to connect. Using
the service name fixed it.

### Enterprise and production example

Teams use bind mounts for reports and source in development, and named volumes for data that must survive
restarts. They use separate networks to keep services that should not talk apart, and always start test runs
from empty data.

### In this repository

- `infrastructure/docker/docker-compose.yml` bind-mounts the report and Allure folders, and the visual
  baseline folders for the `snapshots` service, so results land in your working copy.
- `stack.compose.yml`'s `data-tests` service reaches every dependency by service name (`postgres:5432`,
  `kafka:19092`, `order-service:8080`), while specs run from your machine use the published ports.
- The order service reaches Postgres and MongoDB through Toxiproxy (`toxiproxy:15432`), so the fault
  specs can slow or cut the connection.
- `pnpm stack:down` runs `down -v`, deleting the data, so the next start is clean.

### When to use it and when not to

- Bind mounts for files you need on your machine: reports, baselines.
- Service names for container-to-container traffic.
- Not a named volume for test data you want fresh each run.

### Advantages and disadvantages

| Advantages                                           | Disadvantages                                            |
| ---------------------------------------------------- | -------------------------------------------------------- |
| Results and data where you need them                 | Bind mounts are slow on Windows and macOS for many files |
| Name-based addresses, no numeric addresses to manage | `localhost` means different things inside and outside    |

### Common mistakes

1. `localhost` in a container's settings for another container.
2. A report folder not mounted, so the report is lost.
3. Leftover volumes making tests depend on old data.

### Best practices

- Two sets of [URLs](../../glossary.md#url): published ports for the host, service names inside the network.
- Start every test run from empty data (`down -v`).

### Production recommendations

Back up named volumes that hold real data, keep internal services off published ports, and give each
environment its own network so test traffic cannot reach production.

### Told three ways

- **To a junior engineer:** volumes keep files, networks let containers call each other by name.
- **To a senior engineer:** bind mounts for artefacts, service-name addresses, a fault proxy in the
  path, and clean volumes per run.
- **In an interview:** "Inside the stack, services find each other by name, and the data tests use
  postgres:5432 while host runs use the published port. Reports are bind-mounted back. The order
  service talks to its databases through Toxiproxy, so fault tests can cut the connection."

### Questions

- **Interview:** What does `localhost` mean inside a container?
  <details><summary>Answer</summary>The container itself, not your machine or other containers.</details>
- **Coding:** Mount `./reports` to `/work/reports`.
  <details><summary>Answer</summary>`volumes: ['./reports:/work/reports']`</details>
- **Scenario:** Yesterday's orders appear in today's test results. Fix it.
  <details><summary>Answer</summary>Stop with `down -v` (here `pnpm stack:down`) so the data is deleted.</details>

## Concept: registries: build, tag, push and pull

### What it is

A **registry** stores images. You **tag** an image with the registry's address and a version
(`ghcr.io/owner/aiqa-order-service:1.4.0`), **push** it there, and anyone allowed can **pull** it. Each
pushed image has a **digest**, a hash of its exact bytes; **signing** the digest proves who built it.

### Why we need it

Tests, other teams and production should run the image CI built and tested, not one rebuilt elsewhere.
A registry is how that one image travels; the digest and signature prove it is the same one.

### Simple explanation

```bash
docker build -f apps/order-service/Dockerfile -t ghcr.io/owner/aiqa-order-service:1.4.0 .
echo "$TOKEN" | docker login ghcr.io --username "$USER" --password-stdin   # never type the token
docker push ghcr.io/owner/aiqa-order-service:1.4.0
docker pull ghcr.io/owner/aiqa-order-service:1.4.0

# The digest pins exact bytes; a tag can be moved, a digest cannot.
docker inspect --format '{{index .RepoDigests 0}}' ghcr.io/owner/aiqa-order-service:1.4.0
```

### Analogy

A registry is a warehouse with sealed, numbered boxes. The tag is the label on the shelf, which can be
moved; the digest is the seal's serial number, which cannot. A signature is the factory's stamp on the
seal.

### Diagram

```mermaid
sequenceDiagram
  participant CI as Release workflow
  participant R as ghcr.io
  participant T as Test or production machine
  CI->>CI: docker build, tag with the version
  CI->>R: docker login (workflow token), docker push
  CI->>R: cosign sign the digest, attach the SBOM
  T->>R: docker pull by tag or digest
  T->>T: verify the signature, run
```

### Real-world example

A team pushed `myapp:latest` from CI and again from a laptop. Production pulled the laptop build, which
had a debug flag on. Pushing only from CI, by version, and deploying by digest made "the tested image"
and "the running image" the same thing.

### Enterprise and production example

Companies push only from CI, tag by version and [commit](../../glossary.md#commit), and sign images. They attach a software bill of
materials (SBOM), scan them in the registry, and let clusters run only signed images.

### In this repository

- `.github/workflows/release.yml`: on a release tag it builds the order service and web images, labels
  them with source, version and commit, and pushes them to the [GitHub](../../glossary.md#github) Container Registry (GHCR),
  `ghcr.io/<owner>`.
- It signs each image by digest with cosign and attaches a CycloneDX SBOM as an attestation. It uses
  the workflow's own token (`permissions: packages: write`), so there is no secret to keep.
- Day to day the stack builds its images locally (`build:` in Compose); the registry is for releases.

### When to use it and when not to

- Push from CI for anything others will run.
- Pull by digest where it must be exactly the tested image.
- Not pushing from a laptop to a shared registry.

### Advantages and disadvantages

| Advantages                                   | Disadvantages                            |
| -------------------------------------------- | ---------------------------------------- |
| One tested image travels everywhere          | Registry storage and access to manage    |
| Digests and signatures prove what is running | Signing and verifying add steps to learn |

### Common mistakes

1. Re-pushing the same tag with different contents.
2. `docker login -p token`, which leaves the token in [shell](../../glossary.md#terminal) history.
3. Public images with secrets baked into a layer.

### Best practices

- `--password-stdin` for logins.
- Labels for source, version and commit on every image.

### Production recommendations

Make tags immutable in the registry, sign and verify images, keep an SBOM with each release, and clean
up old images by a retention rule.

### Told three ways

- **To a junior engineer:** build, tag, push to a registry; others pull the same image.
- **To a senior engineer:** CI-only pushes, version tags plus digests, cosign signatures and SBOM
  attestations, short-lived workflow tokens.
- **In an interview:** "Our release workflow builds the order service and web images, labels them,
  and pushes them to GHCR with the workflow's own token. It signs each digest with cosign and attaches
  a CycloneDX SBOM, so anyone can check an image is the one CI built."

### Questions

- **Interview:** Tag or digest: which can change?
  <details><summary>Answer</summary>A tag can be moved to other bytes; a digest is the bytes' hash.</details>
- **Coding:** Log in to GHCR without the token in your history.
  <details><summary>Answer</summary>`echo "$TOKEN" | docker login ghcr.io --username "$USER" --password-stdin`</details>
- **Scenario:** Production runs an image nobody tested. How do you stop that?
  <details><summary>Answer</summary>Push only from CI, deploy by digest, and allow only signed images.</details>

## Exercises

1. Draw the order in which the stack's services start, from the `depends_on` lines.
2. List which URLs the data tests use inside the stack and which a host run uses.

## Hands-on lab

Run `pnpm stack:up`, then `docker compose -f infrastructure/docker/stack.compose.yml ps`, and open
Grafana at `http://localhost:3000`. Stop it with `pnpm stack:down`.

## Mini project

Write a Compose file for a small app of your own with a database: a health check, `service_healthy`,
a test service behind a profile, and a bind-mounted report folder.

## Quiz

1. What does a profile do? <details><summary>Answer</summary>Keeps a service out unless that profile is asked for.</details>
2. How does one container reach another? <details><summary>Answer</summary>By service name on the shared network.</details>
3. What does signing an image prove? <details><summary>Answer</summary>Who built those exact bytes (the digest).</details>

## Flashcards

| Front             | Back                                         |
| ----------------- | -------------------------------------------- |
| `service_healthy` | Wait for the dependency's health check       |
| Profile           | Optional services, started only when named   |
| Bind mount        | Your folder, inside the container            |
| Service name      | A container's address on the Compose network |
| Digest            | Hash of an image's exact bytes               |

## Summary

Compose starts a whole environment, in order, waiting on health checks. Volumes bring files back and
networks let containers call each other by name; `localhost` inside a container is itself. Registries
carry the one tested image, tagged by version, pinned by digest and signed.

## Revision

In a week, explain from memory what `pnpm stack:up` does and why each health check is there.

## See also

- [The course index](README.md).
- The Kubernetes course, next in the course list, for running containers across machines.
