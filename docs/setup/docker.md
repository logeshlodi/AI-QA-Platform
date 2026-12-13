# Docker set-up

The data, messaging, contract, security and load suites need a system with databases and message
brokers. The repository carries one, the order service, and Docker Compose starts it with everything
it talks to. [Local set-up](local.md) comes first.

## Install Docker

- **Windows and macOS:** [Docker Desktop](https://www.docker.com/products/docker-desktop/). On
  Windows it runs on WSL 2; give it at least 8 GB of memory (12 GB if you also run the Android
  emulator or the Kubernetes cluster), as described in [troubleshooting](../troubleshooting.md).
- **Linux:** Docker Engine and the Compose plugin from your distribution or docs.docker.com.

Check: `docker version` shows a Server section, and `docker compose version` answers.

## Start, test, stop

```bash
npx pnpm stack:up        # build and start everything, wait until healthy (prints why if not)
npx pnpm test:data       # Postgres, MongoDB, Kafka, RabbitMQ, gRPC and HTTP suites
npx pnpm test:contract   # Pact consumer tests, then the running service checked against them
npx pnpm perf:load       # k6 against the order service: smoke (default), load or stress
npx pnpm security:zap    # OWASP ZAP attacks the service's API with a Keycloak token
npx pnpm test:newman     # the Postman collection, run by Newman in Docker
npx pnpm stack:down      # stop everything and delete its data
```

`npx pnpm stack:test` does the whole cycle in one command: build, start, run the data suites inside
a container, stop. It is what CI runs.

## What starts, and where to find it

| Service       | What it is for                                                          | On your machine                                                 |
| ------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| Order service | the system under test: HTTP API, gRPC, metrics                          | http://localhost:8088, gRPC `localhost:50051`, metrics :9464    |
| Postgres 17   | orders, lines and stock                                                 | `localhost:5432`, user `aiqa`, password `aiqa`, database `shop` |
| pgvector      | the knowledge index store (`RAG_STORE=pgvector`) and its contract tests | `localhost:5433`, user `aiqa`, password `aiqa`, database `rag`  |
| MongoDB 8     | the audit trail                                                         | `localhost:27017`                                               |
| Kafka 4.3     | orders in, confirmations and rejections out                             | `localhost:9092`                                                |
| RabbitMQ 4.4  | order notifications                                                     | `localhost:5672`, management http://localhost:15672             |
| Keycloak 26   | sign-in and tokens for the API and the web app                          | http://localhost:8180 (admin / admin)                           |
| Edge (Caddy)  | HTTPS in front of the service, for the TLS checks                       | https://localhost:8443 (http://localhost:8089 redirects to it)  |
| Prometheus    | metrics                                                                 | http://localhost:9090                                           |
| Pushgateway   | test-run metrics pushed by the suites                                   | http://localhost:9091                                           |
| Grafana 13    | dashboards: test runs, the order service, load tests                    | http://localhost:3000 (view without signing in)                 |
| Toxiproxy     | sits between the service and its databases, for the fault tests         | http://localhost:8474                                           |
| WireMock      | a stand-in webhook receiver                                             | http://localhost:8091                                           |
| Jaeger        | the service's traces                                                    | http://localhost:16686                                          |

These are local test credentials, fixed in `infrastructure/docker/stack.compose.yml` and never used
anywhere else. Kafka's version can be changed for a run: `KAFKA_VERSION=4.2.2 npx pnpm stack:up`.

## When it does not start

`stack:up` prints the state of every container and the last log lines of any that is not healthy,
then tries once more. Most failures are memory (Docker's VM is too small), a port already in use
(another Postgres or Kafka on your machine), or the first start of Kafka being slow. See
[troubleshooting](../troubleshooting.md).

Next: [Kubernetes](kubernetes.md), the same stack and the suites as Jobs in a cluster.
