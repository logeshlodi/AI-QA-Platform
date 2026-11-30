# Kubernetes set-up

The same stack as [Docker](docker.md), plus Keycloak and the web app, installed with one Helm chart
on a local [kind](https://kind.sigs.k8s.io/) cluster, and the test suites running as Kubernetes Jobs
inside it. This is how a team would run the suites close to the services they test.

## Install the tools

| Tool    | What it does                                | Windows                          | macOS                  |
| ------- | ------------------------------------------- | -------------------------------- | ---------------------- |
| kind    | runs a Kubernetes cluster inside Docker     | `winget install Kubernetes.kind` | `brew install kind`    |
| kubectl | talks to the cluster                        | ships with Docker Desktop        | `brew install kubectl` |
| Helm    | installs the stack as one versioned package | `winget install Helm.Helm`       | `brew install helm`    |

Checked with kind 0.33 (Kubernetes 1.37), Helm 4.3 and Docker Desktop on Windows.

## Start, test, stop

```bash
npx pnpm k8s:up                  # create the cluster, build and load the images, install the chart
npx pnpm k8s:test data           # the data suites as a Job
npx pnpm k8s:test ui             # the UI suite on the cluster's shared Playwright browser server
npx pnpm k8s:test load stress    # k6 against the order service: smoke | load | stress
npx pnpm k8s:status              # pods, Jobs and services
npx pnpm k8s:down                # delete the cluster
```

Reports and k6 summaries are written to `.aiqa/k8s/` on your machine through a mount, so they
survive the cluster. The databases inside it do not: they start empty after `k8s:down`.

## Where to find things

The order service is on http://localhost:30088, Grafana on :30300, Prometheus on :30090, the web app
on :30200 and Keycloak on :30180. The full table, the chart's values and how each Job is built are in
[`infrastructure/kubernetes/README.md`](../../infrastructure/kubernetes/README.md).

## Memory

The cluster runs the whole stack again, so it needs several GB of Docker's memory. On a laptop, stop it when you are not using
it (`docker stop aiqa-control-plane`, and `docker start` to resume): an idle cluster still takes
memory that the emulator or a browser run may need.

Next: [CI/CD](ci-cd.md).
