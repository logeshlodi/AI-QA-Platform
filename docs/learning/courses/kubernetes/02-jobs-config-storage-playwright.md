# Kubernetes 2: Jobs, configuration, storage and Playwright in the cluster

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [Clusters, pods, Deployments and Services](01-clusters-pods-services.md)
- **Learning objectives:** by the end you can
  - run a test suite as a Job, and a check on a schedule as a CronJob;
  - pass settings with ConfigMaps and secrets with Secrets, and know what each protects;
  - keep data with volumes, PersistentVolumes and PersistentVolumeClaims, and get test results out.

## Concept: Jobs, CronJobs and Playwright in the cluster

### What it is

A **Job** runs a pod until it finishes, then stops: the right shape for a test suite. A **CronJob**
creates a Job on a schedule. Here, the [UI](../../glossary.md#ui) suite runs as a Job whose browsers live in a separate
Deployment, a **[Playwright](../../glossary.md#playwright) browser server** (`playwright run-server`). The tests connect to it with a
WebSocket address instead of launching browsers themselves.

### Why we need it

A Deployment restarts a pod that exits, which is wrong for tests: they should run once and report. Jobs
run inside the cluster network, so tests reach services by name, as [production](../../glossary.md#production) clients would. A shared
browser server keeps the test pods small.

### Simple explanation

```yaml
apiVersion: batch/v1
kind: Job
metadata: { name: aiqa-ui-1 }
spec:
  backoffLimit: 0 # Kubernetes never reruns it: Playwright retries tests itself
  ttlSecondsAfterFinished: 86400 # kept a day for kubectl logs
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: tests
          image: aiqa/tests:dev
          workingDir: /work/packages/playwright-framework
          command: ['sh', '-c', 'npx playwright test --project=chromium']
          env:
            - { name: PW_WS_ENDPOINT, value: 'ws://playwright-server:3000/' } # browsers on the server
```

```ts
// playwright.config.ts, inside use: with PW_WS_ENDPOINT set, connect instead of launching.
...(process.env.PW_WS_ENDPOINT
  ? { connectOptions: { wsEndpoint: process.env.PW_WS_ENDPOINT, exposeNetwork: '<loopback>' } }
  : {}),
```

```yaml
kind: CronJob
spec:
  schedule: '*/15 * * * *' # every 15 minutes
  concurrencyPolicy: Forbid # never two at once
```

### Analogy

A Deployment is a shop that must stay open; a Job is a delivery van that goes out, delivers, and comes
back. A CronJob is the van's timetable. The browser server is a shared fleet of cars the drivers borrow.

### Diagram

```mermaid
sequenceDiagram
  participant You as pnpm k8s:test ui
  participant K as Kubernetes
  participant J as Job pod (tests)
  participant PS as playwright-server
  participant OS as order-service and sites
  You->>K: helm renders the ui Job
  K->>J: start the pod
  J->>PS: connect ws://playwright-server:3000/
  PS->>OS: browsers open the pages
  J-->>J: write reports and history to /work/.aiqa
  J-->>K: exit code
  You->>K: kubectl logs -f job/... and the exit code
```

### Real-world example

A team ran tests as a Deployment. Each time the suite finished, Kubernetes restarted it, and it ran
again and again, filling the reports store. A Job with `restartPolicy: Never` ran it once.

### Enterprise and production example

Teams run test suites as Jobs in a namespace next to the system under test. They run synthetic checks of live
paths as CronJobs, and load tests with an operator that spreads k6 over several pods.

### In this repository

- `templates/jobs/data.yaml` and `jobs/ui.yaml`: the suites as Jobs, rendered by `pnpm k8s:test data`
  or `ui`; `backoffLimit: 0`, `restartPolicy: Never` and a day's retention come from `aiqa.jobSpec`.
- `templates/playwright-server.yaml`: the browser server, run from the tests image so client and
  server Playwright versions match; the UI Job connects with `PW_WS_ENDPOINT`.
- `templates/synthetic.yaml`: a CronJob every 15 minutes walking a customer's path and pushing the
  result to the Pushgateway, with `concurrencyPolicy: Forbid`.
- `jobs/load.yaml`: a k6 operator `TestRun`, so the weekly load profile is spread over three [runner](../../glossary.md#runner) pods.

### When to use it and when not to

- A Job for anything that runs to the end: suites, migrations, data seeding.
- A CronJob for checks on a schedule.
- Not a Job retried by Kubernetes for tests that have their own retries.

### Advantages and disadvantages

| Advantages                                      | Disadvantages                                    |
| ----------------------------------------------- | ------------------------------------------------ |
| Tests run inside the network, like real clients | Results must be copied or mounted out of the pod |
| One browser server shared by many test pods     | Client and server Playwright versions must match |

### Common mistakes

1. A Deployment for a test run.
2. `backoffLimit` above zero, so a failing suite runs three times over.
3. A browser server on a different Playwright version from the tests.

### Best practices

- Name each Job run uniquely (here `aiqa-ui-<id>`), so runs do not collide.
- Follow the logs with `kubectl logs -f job/<name>` and take the [exit code](../../glossary.md#exit-code) from the Job.

### Production recommendations

Keep the browser server inside the cluster only (never published), give Jobs resource requests so they
are scheduled fairly, and clean up finished Jobs with a time to live.

### Told three ways

- **To a junior engineer:** a Job runs your tests once inside the cluster and stops.
- **To a senior engineer:** suites as non-retried Jobs, a shared run-server for browsers on matching
  versions, CronJobs for synthetic checks, an operator for distributed load.
- **In an interview:** "Our suites run as Kubernetes Jobs with backoffLimit 0, because Playwright retries
  tests itself. The UI Job connects to a playwright run-server Deployment built from the same image, so
  versions match. A CronJob walks a customer path every 15 minutes."

### Questions

- **Interview:** Why `backoffLimit: 0` for a test Job?
  <details><summary>Answer</summary>Playwright already retries tests; a rerun of the whole Job would only repeat the result.</details>
- **Coding:** Make tests use a remote browser server at `ws://playwright-server:3000/`.
  <details><summary>Answer</summary>`use: { connectOptions: { wsEndpoint: 'ws://playwright-server:3000/' } }`</details>
- **Scenario:** A CronJob's runs overlap and both fail. Fix it.
  <details><summary>Answer</summary>`concurrencyPolicy: Forbid`.</details>

## Concept: ConfigMaps and Secrets

### What it is

A **ConfigMap** holds settings (key and value pairs, or whole files) that pods read as environment
variables or as files. A **Secret** has the same shape but is meant for passwords, tokens and keys: it
is kept apart, can be encrypted at rest, and access to it can be limited. Values in a Secret's `data`
are base64-encoded, which is not encryption.

### Why we need it

The same image runs in many environments with different settings. Settings belong outside the image, so
changing one is a configuration change, not a rebuild. Secrets need stricter handling than other
settings.

### Simple explanation

```yaml
apiVersion: v1
kind: ConfigMap
metadata: { name: prometheus-config }
data:
  prometheus.yml: |
    scrape_configs: [ ... ]
---
# Mounted as a file in the pod:
volumes:
  - { name: config, configMap: { name: prometheus-config } }
---
apiVersion: v1
kind: Secret
metadata: { name: web-session }
type: Opaque
data:
  SESSION_SECRET: ZGV2LW9ubHktZXhhbXBsZQ== # base64 of "dev-only-example": encoded, not encrypted
```

### Analogy

A ConfigMap is the notice board in the staff room: anyone may read it. A Secret is the key box: same
building, but locked, and only some people get the code.

### Diagram

```mermaid
flowchart LR
  CM["ConfigMap: prometheus.yml"] -- mounted as a file --> PR[prometheus pod]
  CM2["ConfigMap: keycloak-realm"] -- mounted --> KC[keycloak pod]
  SC["Secret: web-session"] -- env var --> WEB[web pod]
  RBAC["access rules"] -. limit who reads .-> SC
```

### Real-world example

A team put a database password in a ConfigMap. It appeared in a `kubectl describe` output pasted into a
public ticket. Secrets are not shown that way, and access rules can stop most people reading them.

### Enterprise and production example

Companies keep secrets in a vault and sync them into Kubernetes Secrets, encrypt etcd at rest, and give
each service account read access to only the Secrets its pods need. Settings go in ConfigMaps generated
from the [repository](../../glossary.md#repository).

### In this repository

- ConfigMaps carry whole configuration files: `prometheus-config`, `loki-config`, `alloy-config`, the
  Grafana dashboards and data sources, and Keycloak's realm (`--set-file keycloak.realm=…`).
- `templates/web.yaml` makes the `web-session` Secret once with a random value and keeps it across
  upgrades (it looks up the existing one), so sign-ins survive a redeploy.
- Test-only credentials in the chart use the `dev-only-` prefix (for example `dev-only-partner-key-current`)
  and are published on purpose; no real secret is in the chart.
- Pods that do not call the Kubernetes [API](../../glossary.md#api) set `automountServiceAccountToken: false`, so they hold no
  token at all.

### When to use it and when not to

- ConfigMaps for settings and configuration files.
- Secrets for anything that grants access.
- Not a Secret committed to the repository with a real value; generate it or sync it from a vault.

### Advantages and disadvantages

| Advantages                         | Disadvantages                                   |
| ---------------------------------- | ----------------------------------------------- |
| One image, many environments       | A changed ConfigMap may need the pods restarted |
| Secrets kept apart, access limited | base64 looks like protection but is not         |

### Common mistakes

1. Passwords in ConfigMaps.
2. Believing base64 hides a value.
3. Every pod with a service account token it never uses.

### Best practices

- Configuration files as ConfigMaps generated from files in the repository.
- `automountServiceAccountToken: false` unless the pod calls the API.

### Production recommendations

Sync secrets from a vault, encrypt etcd, rotate secrets, and review which service accounts can read
which Secrets.

### Told three ways

- **To a junior engineer:** ConfigMaps hold settings; Secrets hold passwords, kept more carefully.
- **To a senior engineer:** configuration files as mounted ConfigMaps, Secrets generated in-chart and
  kept across upgrades, no unused service account tokens, dev-only test credentials.
- **In an interview:** "Prometheus, Loki and Keycloak get their configuration as ConfigMaps mounted as
  files. The web app's session secret is generated once by the chart and kept across upgrades. Pods
  that don't call the API mount no service account token."

### Questions

- **Interview:** Is a Secret's value encrypted?
  <details><summary>Answer</summary>Not by base64; only if etcd encryption is turned on. base64 is just encoding.</details>
- **Coding:** Mount ConfigMap `loki-config` as a volume.
  <details><summary>Answer</summary>`volumes: [{ name: config, configMap: { name: loki-config } }]` plus a `volumeMount`.</details>
- **Scenario:** A password shows in a pasted `kubectl describe`. What went wrong?
  <details><summary>Answer</summary>It was in a ConfigMap or plain env value; put it in a Secret and limit who can read it.</details>

## Concept: volumes, PersistentVolumes and PersistentVolumeClaims

### What it is

A **volume** is storage mounted into a pod. An `emptyDir` lives as long as the pod; a `hostPath` is a
folder on the node. A **PersistentVolume** (PV) is storage that outlives pods. A
**PersistentVolumeClaim** (PVC) is a pod's request for such storage ("2 GiB, one writer"), which a
storage class fills by creating a PV.

### Why we need it

A pod's own file system is gone when the pod is replaced. A broker that loses its log loses messages;
a test Job's report must reach you after the pod is deleted.

### Simple explanation

```yaml
# Test data only: start empty every time, gone with the pod.
volumes: [{ name: data, emptyDir: {} }]
---
# Kafka's log must survive the pod: claim persistent storage.
apiVersion: v1
kind: PersistentVolumeClaim
metadata: { name: kafka-data }
spec:
  accessModes: [ReadWriteOnce]
  resources: { requests: { storage: 2Gi } }
---
# Test results onto the node, which kind maps to a folder on your machine.
volumes: [{ name: results, hostPath: { path: /aiqa-data, type: DirectoryOrCreate } }]
```

### Analogy

`emptyDir` is a whiteboard wiped when the meeting ends. A PVC is booking a storage unit: you ask for a
size and the warehouse (storage class) gives you a unit (PV) that stays when you leave.

### Diagram

```mermaid
flowchart LR
  PG["postgres pod"] --> ED["emptyDir: empty each start"]
  KF["kafka pod"] --> PVC["PVC kafka-data, 2Gi"] --> PV["PV from kind's local-path provisioner"]
  JOB["test Job pod"] --> HP["hostPath /aiqa-data on the kind node"]
  HP --> LAP["your .aiqa folder (kind extraMounts)"]
```

### Real-world example

A chaos test killed the broker's pod. With its log inside the pod, the new pod started empty and the
messages that were published but not yet consumed were gone. A persistent volume kept them.

### Enterprise and production example

Databases in production use PVCs on replicated storage or run as managed services outside the cluster.
Test environments use throw-away storage, so every run starts clean, except where a test checks that
data survives a restart.

### In this repository

- `templates/postgres.yaml`: test data only, so it lives in an `emptyDir` and starts empty.
- `templates/kafka.yaml`: Kafka's log is on the `kafka-data` PVC. Its comment explains why: with the log
  in the pod, the chaos run lost 7 of 300 orders when the broker's pod was killed. kind's local-path
  provisioner backs the claim.
- Test Jobs mount a `hostPath` (`/aiqa-data`), which kind's `extraMounts` (written by `scripts/k8s.mjs`)
  map to the repository's `.aiqa` folder, so reports and run history land on your machine.

### When to use it and when not to

- `emptyDir` for test data and scratch files.
- A PVC for anything that must survive a pod's restart.
- `hostPath` only on a local cluster you control; never in shared or production clusters.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                            |
| --------------------------------------------- | -------------------------------------------------------- |
| Data lives exactly as long as it should       | PVCs depend on the cluster's storage classes             |
| Results reach your machine from a deleted pod | `hostPath` ties a pod to one node and is a security risk |

### Common mistakes

1. A broker or database with its data inside the container.
2. A PVC that keeps old test data between runs.
3. `hostPath` in a shared cluster.

### Best practices

- Decide per service: throw-away, or must survive a restart.
- Test the "must survive" cases by killing pods on purpose.

### Production recommendations

Back up persistent volumes, use storage classes with replication, and keep stateful systems few and
well understood, or managed outside the cluster.

### Told three ways

- **To a junior engineer:** volumes keep files; some last as long as the pod, some longer.
- **To a senior engineer:** emptyDir for test data, a PVC for the broker's log, a hostPath plus kind
  extraMounts for results.
- **In an interview:** "Postgres uses an emptyDir, so each run starts clean. Kafka's log is on a PVC,
  because a chaos run with the log in the pod lost 7 of 300 orders when the broker was killed. Test Jobs
  write results to a hostPath that kind maps to our .aiqa folder."

### Questions

- **Interview:** PV or PVC: which does a pod use?
  <details><summary>Answer</summary>The PVC; the storage class provides a PV to satisfy it.</details>
- **Coding:** Give a pod scratch space that is deleted with it.
  <details><summary>Answer</summary>`volumes: [{ name: scratch, emptyDir: {} }]`</details>
- **Scenario:** After the broker pod restarts, some orders are never processed. Why, and the fix?
  <details><summary>Answer</summary>Its log was in the pod; put it on a PVC.</details>

## Exercises

1. For every service in the chart, say whether its storage is throw-away or persistent, and why.
2. List the ConfigMaps in `templates/` and which pod mounts each.

## Hands-on lab

Run `pnpm k8s:test data`, watch the Job with `kubectl get jobs -n aiqa --context kind-aiqa -w`, then open
the report the Job wrote into your `.aiqa` folder.

## Mini project

Write a Job that runs one Playwright spec against a Service in a kind cluster, connecting to a
`playwright run-server` Deployment, with results on a `hostPath`.

## Quiz

1. What does a CronJob create? <details><summary>Answer</summary>A Job, on a schedule.</details>
2. Is base64 encryption? <details><summary>Answer</summary>No.</details>
3. Why is Kafka's log on a PVC here? <details><summary>Answer</summary>So killing its pod loses no messages.</details>

## Flashcards

| Front        | Back                                   |
| ------------ | -------------------------------------- |
| Job          | Runs a pod to the end, then stops      |
| CronJob      | Creates Jobs on a schedule             |
| `run-server` | A shared Playwright browser server     |
| ConfigMap    | Settings and files for pods            |
| PVC          | A pod's request for persistent storage |

## Summary

Suites run as Jobs that never retry, UI tests borrow browsers from a shared Playwright server, and
CronJobs run checks on a schedule. ConfigMaps carry settings, Secrets carry access. Throw-away data uses
`emptyDir`, data that must survive uses a PVC, and results reach your machine through a mounted folder.

## Revision

In a week, explain from memory how a UI test reaches a browser inside the cluster.

## See also

- [The course index](README.md).
- `infrastructure/kubernetes/README.md`, the chaos and scaling sections.
