# Docker 1: images, containers and Dockerfiles

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Beginner to intermediate
- **Prerequisites:** [The computer and the terminal](../../level-0/06-computer-and-terminal.md)
- **Learning objectives:** by the end you can
  - explain what an image and a container are, and pull, run and stop one;
  - read and write a Dockerfile, and order it so rebuilds are fast;
  - build an image for a service and run tests in a container that matches [CI](../../glossary.md#ci).

## Concept: images and containers

### What it is

An **image** is a packaged file system plus a start command: an [operating system](../../glossary.md#os)'s user space, a
language runtime, your code and its libraries. A **container** is a running copy of an image, isolated
from other processes on the machine. **Docker** builds images and runs containers. Images come from a
**registry**, such as Docker Hub or [GitHub](../../glossary.md#github)'s (`ghcr.io`), and are named `name:tag`.

### Why we need it

"It works on my machine" usually means a different version of Node, a browser or a system library.
A container brings exactly the versions the image has, so a test run on a laptop matches the one on CI,
and a database for tests starts with one command.

### Simple explanation

```bash
docker pull postgres:17-alpine              # download the image (a tag picks the version)
docker run -d --name db -e POSTGRES_PASSWORD=dev-only-pw -p 5432:5432 postgres:17-alpine
                                            # -d: in the background; -p host:container port
docker ps                                   # running containers
docker logs db                              # its output
docker exec -it db psql -U postgres         # run a command inside it
docker stop db && docker rm db              # stop it, then delete the container (the image stays)
```

### Analogy

An image is a recipe card with every ingredient sealed in the envelope; a container is the dish
cooked from it. You can cook many dishes from one card, and throwing a dish away leaves the card.

### Diagram

```mermaid
flowchart LR
  REG["registry: postgres:17-alpine"] -- pull --> IMG[image on your machine]
  IMG -- run --> C1[container db]
  IMG -- run --> C2[another container]
  C1 -- stop, rm --> GONE[deleted; the image stays]
```

### Real-world example

A team's [API](../../glossary.md#api) tests passed on CI and failed for a new joiner, whose local Postgres was version 12; the
tests used a version 15 feature. Running Postgres from the same image as CI ended the difference.

### Enterprise and production example

Companies run services as containers in [production](../../glossary.md#production), so tests run against the same images that ship.
Images are pinned to a tag (better, a digest), scanned for known vulnerabilities, and pulled from an
internal registry that mirrors the public ones.

### In this repository

- `infrastructure/docker/stack.compose.yml` runs the system the data suites test from public images
  pinned by tag: `postgres:17-alpine`, `mongo:8.0`, `apache/kafka`, Keycloak, RabbitMQ and more.
- The [Playwright](../../glossary.md#playwright) image `mcr.microsoft.com/playwright:v1.66.1-noble` has the browsers and their system
  libraries; the dev container and the test image use it, and `scripts/check-playwright-image.mjs`
  warns when its tag lags behind `@playwright/test`.

### When to use it and when not to

- Containers for databases, brokers and services your tests need.
- A container to run tests exactly as CI does (fonts, browsers, operating system).
- Not for a quick [unit test](../../glossary.md#unit-test) run on your laptop; Node alone is faster.

### Advantages and disadvantages

| Advantages                                     | Disadvantages                                                                          |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| Same versions everywhere; start in seconds     | Images take disk space and download time                                               |
| Throw-away: a broken container is just deleted | On Windows and macOS containers run in a small [virtual machine](../../glossary.md#vm) |

### Common mistakes

1. `latest` as the tag, so the version changes under you.
2. Expecting data to survive `docker rm` (it does not, without a volume: next chapter).
3. Forgetting `-p`, then wondering why `localhost:5432` refuses the connection.

### Best practices

- Pin every image to a tag; record why when you change it.
- Name containers you start by hand, so `docker logs` and `stop` are easy.

### Production recommendations

Pin images by digest in production, scan them in CI, and pull through a registry mirror so a public
registry's rate limits cannot stop your builds.

### Told three ways

- **To a junior engineer:** an image is the package, a container is it running.
- **To a senior engineer:** tag- or digest-pinned images from a mirror, containers as throw-away
  dependencies, the same image on laptop and CI.
- **In an interview:** "Our data suites run against Postgres, MongoDB, Kafka and the order service as
  containers, all pinned by tag. [UI](../../glossary.md#ui) tests can run in the Playwright image, the same one CI uses, so
  fonts and browsers match."

### Questions

- **Interview:** Image or container: which one runs?
  <details><summary>Answer</summary>The container; the image is the package it runs from.</details>
- **Coding:** Start Redis 7 in the background on port 6379.
  <details><summary>Answer</summary>`docker run -d --name cache -p 6379:6379 redis:7`</details>
- **Scenario:** Tests can't reach a database container on `localhost`. What do you check?
  <details><summary>Answer</summary>That the port was published with `-p` and the container is running (`docker ps`).</details>

## Concept: writing a Dockerfile

### What it is

A **Dockerfile** is the recipe for an image. Each instruction adds a **layer**. `FROM` picks the base
image, `WORKDIR` sets the folder, `COPY` adds files and `RUN` runs a command while building. `ENV` sets
variables, `USER` picks who the process runs as, `EXPOSE` documents ports, and `CMD` is the command the
container starts with. A **`.dockerignore`** keeps files out of the build.

### Why we need it

To run your own service or test suite in a container, you need your own image. The order of the
instructions decides how fast rebuilds are, and a few lines decide how safe the image is.

### Simple explanation

```dockerfile
FROM node:24-slim
WORKDIR /work
RUN npm install -g --ignore-scripts pnpm@10.34.9

# Dependencies first: this layer is reused until a package.json or the lockfile changes.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/order-service/package.json apps/order-service/
RUN pnpm install --frozen-lockfile --filter "@aiqa/order-service..." --prod --ignore-scripts

# Code last: a code change rebuilds only from here.
COPY apps/order-service apps/order-service
WORKDIR /work/apps/order-service
ENV NODE_ENV=production
USER node                              # not root
EXPOSE 8080
CMD ["node", "--import", "tsx", "src/main.ts"]   # Node is the main process: it gets SIGTERM
```

### Analogy

Layers are a stack of transparent sheets. Change a sheet near the top and only the sheets above it are
redrawn; change the bottom one and you redraw the whole stack. Put what changes least at the bottom.

### Diagram

```mermaid
flowchart TB
  L1["FROM node:24-slim"] --> L2[install pnpm]
  L2 --> L3["COPY manifests and lockfile"]
  L3 --> L4["RUN pnpm install (slow, cached)"]
  L4 --> L5["COPY the code (changes often)"]
  L5 --> L6["USER node, CMD"]
  CH[a code change] -. rebuilds only .-> L5
```

### Real-world example

A team copied the whole [repository](../../glossary.md#repository) before `npm install`. Every one-line change reinstalled every
package, and builds took eight minutes. Copying the manifests first cut a code-only rebuild to twenty
seconds.

### Enterprise and production example

Production images are small (a `slim` or distroless base) and run as a non-root user. They install only runtime
dependencies and have their start command as the main process so they stop cleanly. Builds add labels
for the source, version and [commit](../../glossary.md#commit).

### In this repository

- `apps/order-service/Dockerfile`: manifests before code, `--prod` and `--filter` to install only what
  the service needs, `USER node`, and a `CMD` that runs Node directly. Its comment says why: through
  pnpm a clean stop was reported as [exit code](../../glossary.md#exit-code) 1.
- `infrastructure/docker/Dockerfile`: the test image, built on the Playwright image, with the
  dependency layer first; it copies every workspace manifest because a frozen install checks the whole
  lockfile.
- `.dockerignore` keeps `node_modules`, reports and `.git` out of the build context.

### When to use it and when not to

- A Dockerfile for each service you build and for a test image that must match CI.
- Not a Dockerfile for something an official image already does well (Postgres, Kafka).

### Advantages and disadvantages

| Advantages                                       | Disadvantages                                             |
| ------------------------------------------------ | --------------------------------------------------------- |
| The build is written down and repeatable         | Layer order mistakes make builds slow                     |
| Non-root and slim bases reduce what can go wrong | Monorepos need every manifest copied for a frozen install |

### Common mistakes

1. `COPY . .` before installing dependencies.
2. Running as root because it is the default.
3. `CMD npm start`, so signals go to npm and the app is killed instead of stopping cleanly.

### Best practices

- `--frozen-lockfile` in builds, so the image has exactly the locked versions.
- One comment per non-obvious line: future readers will ask why.

### Production recommendations

Build in CI, not on laptops; label images with the commit; scan them; and use multi-stage builds when
the build needs tools the running image does not.

### Told three ways

- **To a junior engineer:** a Dockerfile is a list of steps that makes an image.
- **To a senior engineer:** dependency layers before code, frozen installs, runtime-only dependencies,
  non-root user, exec-form `CMD` so the process gets signals.
- **In an interview:** "The order service's Dockerfile copies manifests and the lockfile first and
  installs only its runtime dependencies with a pnpm filter. Then it copies the code. It runs as the
  node user, and Node is the main process, so SIGTERM (the signal asking a program to stop) closes connections and exits 0."

### Questions

- **Interview:** Why copy `package.json` before the code?
  <details><summary>Answer</summary>So the install layer is cached until dependencies change.</details>
- **Coding:** Run the container as the `node` user.
  <details><summary>Answer</summary>`USER node` before `CMD`.</details>
- **Scenario:** A container takes ten seconds to stop and exits with 137. Why?
  <details><summary>Answer</summary>The app is not the main process or ignores SIGTERM, so Docker kills it; use exec-form `CMD` and handle the signal.</details>

## Concept: building images and running tests in a container

### What it is

`docker build` turns a Dockerfile and a **build context** (the folder sent to Docker) into an image,
tagged with `-t`. You can then run the image like any other. Running the test suite in a container built
on the Playwright image gives the same browsers, fonts and operating system as CI.

### Why we need it

Visual comparison baselines depend on fonts and rendering, which differ between Windows, macOS and
Linux. Making and checking them in the same Linux image as CI is the only way they match.

### Simple explanation

```bash
# From the repository root; -f names the Dockerfile, "." is the build context.
docker build -f apps/order-service/Dockerfile -t aiqa-order-service:dev .
docker run --rm -p 8080:8080 aiqa-order-service:dev      # --rm: delete the container on exit

# Run the UI suite in the Playwright-based test image (Compose builds it for you):
docker compose -f infrastructure/docker/docker-compose.yml up --build tests

# Make the Linux visual baselines CI compares against:
docker compose -f infrastructure/docker/docker-compose.yml run --rm snapshots
```

Chromium needs more shared memory than Docker gives by default; `ipc: host` (or `--ipc=host`) fixes
crashes that look random.

### Analogy

Photographing a product in the same studio, with the same lights, as the catalogue does. Photos taken
at home never quite match.

### Diagram

```mermaid
sequenceDiagram
  participant You
  participant D as Docker
  participant C as test container
  You->>D: docker compose up --build tests
  D->>D: build the image from infrastructure/docker/Dockerfile (cached layers)
  D->>C: start with ipc host, reports folder mounted
  C->>C: pnpm test inside Linux with the CI browsers
  C-->>You: report written to your folder, exit code is the run result
```

### Real-world example

A team's screenshot tests failed on every CI run after a designer updated the baselines on a Mac. The
font smoothing differed by a few pixels everywhere. Generating baselines in the CI image fixed it for
good.

### Enterprise and production example

Teams run suites in containers on CI (a `container:` job or a Kubernetes pod), keep one test image per
Playwright version, and make visual baselines only in that image.

### In this repository

- `infrastructure/docker/docker-compose.yml`: the `tests` service runs the suite in the test image, with
  `ipc: host` and the report folders mounted back to your machine; `snapshots` and
  `dashboard-snapshots` refresh the Linux visual baselines.
- Azure DevOps runs its UI shards inside the Playwright image (`container: { image: $(PW_IMAGE) }`).
- On CI only the `visual` job compares baselines (`PW_VISUAL=1`), in the image that created them, as the
  comment in `playwright.config.ts` explains.

### When to use it and when not to

- A test container for visual baselines and for reproducing a CI-only failure.
- `--rm` for one-off runs, so stopped containers do not pile up.
- Not for everyday debugging with the Playwright inspector: a local run is easier.

### Advantages and disadvantages

| Advantages                                   | Disadvantages                                           |
| -------------------------------------------- | ------------------------------------------------------- |
| Identical rendering to CI; no local installs | Slower start; debugging with a headed browser is harder |
| One command to reproduce a CI-only failure   | The image is large (browsers included)                  |

### Common mistakes

1. Building from the wrong folder, so `COPY` cannot find files outside the context.
2. No `ipc: host`, so Chromium crashes under load.
3. Not mounting the report folder, so the report disappears with the container.

### Best practices

- Build from the repository root with `-f` for a monorepo.
- Keep the image tag equal to the Playwright version.

### Production recommendations

Cache image layers in CI (or pull a prebuilt test image) so a test job does not rebuild browsers each
run, and rebuild the image when the Playwright version changes.

### Told three ways

- **To a junior engineer:** build an image, run your tests inside it, get the report back.
- **To a senior engineer:** a Playwright-based test image, `ipc: host`, mounted report folders,
  baselines only in that image.
- **In an interview:** "Visual baselines are made and compared only in our Playwright-based Linux
  image, through a Compose service, so rendering matches CI. The same image runs the suite with
  ipc host and the report folders mounted."

### Questions

- **Interview:** What is the build context?
  <details><summary>Answer</summary>The folder sent to Docker; `COPY` can only use files inside it.</details>
- **Coding:** Build `apps/web/Dockerfile` from the root as `aiqa-web:dev`.
  <details><summary>Answer</summary>`docker build -f apps/web/Dockerfile -t aiqa-web:dev .`</details>
- **Scenario:** Screenshot tests pass locally and fail on CI by a few pixels everywhere. Fix it.
  <details><summary>Answer</summary>Make the baselines in the same Linux image CI uses (`run --rm snapshots`).</details>

## Exercises

1. Pull `postgres:17-alpine`, run it, connect with `docker exec … psql`, then remove it.
2. Reorder a Dockerfile you know so dependencies install before the code is copied.

## Hands-on lab

Build the order service image from the repository root. Then list its layers with
`docker image history aiqa-order-service:dev`, and find the install layer and the code layer.
Change one file in `apps/order-service/src`, build again, and see which layers were cached.

## Mini project

Write a Dockerfile for a small Node script of your own: slim base, non-root user, dependencies before
code, exec-form `CMD`. Build it twice and see the cached layers in the output.

## Quiz

1. What does `--rm` do? <details><summary>Answer</summary>Deletes the container when it exits.</details>
2. Which instruction picks the base image? <details><summary>Answer</summary>`FROM`.</details>
3. Why `ipc: host` for Chromium? <details><summary>Answer</summary>It needs more shared memory than the default.</details>

## Flashcards

| Front         | Back                                   |
| ------------- | -------------------------------------- |
| Image         | Packaged file system and start command |
| Container     | A running copy of an image             |
| Layer         | One instruction's change, cached       |
| Build context | The folder sent to `docker build`      |
| `USER node`   | Run as a non-root user                 |

## Summary

Images are packages, containers are them running. A Dockerfile builds an image in cached layers, so
dependencies go before code; run as non-root with the app as the main process. Test containers built
on the Playwright image make runs and visual baselines match CI.

## Revision

In a week, write the order service's Dockerfile from memory and compare.

## See also

- Next in the course: Docker 2, Compose, volumes, networks and registries.
- [CI/CD 1: how a pipeline runs](../ci-cd/01-how-a-pipeline-runs.md).
