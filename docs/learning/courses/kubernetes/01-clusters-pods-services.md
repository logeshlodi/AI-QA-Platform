# Kubernetes 1: clusters, pods, Deployments and Services

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Docker 2: Compose, volumes, networks and registries](../docker/02-compose-volumes-networks-registries.md)
- **Learning objectives:** by the end you can
  - explain what a cluster is: the control plane, the scheduler and the worker nodes;
  - describe a pod, a ReplicaSet and a Deployment, and say how Kubernetes keeps the right number running;
  - reach pods through a Service, and keep environments apart with namespaces.

The examples come from the Helm chart in `infrastructure/kubernetes/aiqa-stack`, which runs this
[repository](../../glossary.md#repository)'s whole test stack on a local cluster made with kind.

## Concept: the cluster, the control plane and nodes

### What it is

**Kubernetes** runs containers across a group of machines called a **cluster**. The **control plane** is
the brain. The [API](../../glossary.md#api) server takes every request and etcd stores what should exist. The **scheduler** picks a
machine for each new pod, and controllers keep reality equal to what was asked for. **Worker nodes** are
the machines that run the containers; each has a kubelet (the node's agent) and a container runtime.

### Why we need it

Compose runs a stack on one machine. When a test environment needs more than one machine, should heal
itself when something crashes, or must match how [production](../../glossary.md#production) runs, Kubernetes does that.

### Simple explanation

You do not tell Kubernetes "start this container". You tell it "this should exist": a file describing
the desired state, sent with `kubectl apply` or installed by Helm. Controllers then work until the
cluster matches it, and keep it matching.

```bash
kind create cluster --name aiqa     # a cluster in one Docker container, for a laptop
kubectl get nodes                   # the machines
kubectl get pods -n aiqa            # what runs in the aiqa namespace
kubectl describe pod <name> -n aiqa # why a pod is not starting (events at the bottom)
```

### Analogy

A restaurant manager with a seating plan. You hand over the plan (desired state). The host (scheduler)
seats each party at a free table (node) and the waiters (kubelets) serve them. If a table empties, the
manager seats someone again so the plan stays true.

### Diagram

```mermaid
flowchart TB
  subgraph CP [control plane]
    API[API server]
    ETCD[(etcd: desired state)]
    SCH[scheduler]
    CTL[controllers]
  end
  K[kubectl or Helm] --> API
  API --> ETCD
  SCH -- picks a node --> API
  CTL -- makes reality match --> API
  subgraph N1 [worker node]
    KL1[kubelet] --> P1[pods]
  end
  API --> KL1
```

### Real-world example

A team's shared test environment was a [VM](../../glossary.md#vm) with scripts that started services in order. When one crashed
at night, nightly tests failed until someone restarted it. On Kubernetes the controller restarted the
crashed pod in seconds, and the nightly run carried on.

### Enterprise and production example

Companies run managed clusters (on Azure, Amazon Web Services or Google Cloud) where the provider runs the control plane.
Test environments are namespaces or small clusters made from the same charts as production.

### In this repository

- `pnpm k8s:up` (`scripts/k8s.mjs`) makes a kind cluster called `aiqa`, builds the order service, web and
  tests images, loads them into the kind node with `kind load docker-image`, and installs the chart.
- kind runs a whole cluster (control plane and node) in one Docker container, so the laptop and the
  `Kubernetes` [GitHub](../../glossary.md#github) workflow use the same set-up.
- `infrastructure/kubernetes/README.md` lists every command, the versions it was checked with, and what
  runs where.

### When to use it and when not to

- Kubernetes when tests must run as production runs, across machines, or heal themselves.
- kind or a similar local cluster for learning and for testing charts.
- Not for a small stack a Compose file runs well on one machine.

### Advantages and disadvantages

| Advantages                                             | Disadvantages                                                     |
| ------------------------------------------------------ | ----------------------------------------------------------------- |
| Self-healing; runs across machines; same as production | Many new ideas and files to learn                                 |
| Desired state is written down and repeatable           | Even an idle cluster uses [CPU](../../glossary.md#cpu) and memory |

### Common mistakes

1. Starting pods by hand instead of describing a Deployment.
2. Reading `kubectl get pods` but not `describe` when one is stuck.
3. Forgetting the namespace (`-n`), then "the pod does not exist".

### Best practices

- Everything as files (charts, manifests) in the repository.
- `kubectl describe` and `kubectl logs` first when something is wrong.

### Production recommendations

Use a managed control plane, keep cluster versions current, and give test environments their own
namespaces with resource quotas, so tests cannot starve each other.

### Told three ways

- **To a junior engineer:** you write down what should run; Kubernetes makes it so and keeps it so.
- **To a senior engineer:** declarative desired state through the API server, scheduler placement,
  reconciling controllers, kubelets on worker nodes.
- **In an interview:** "Our test stack runs on a kind cluster made by one command, with the images built
  and loaded into the node. A Helm chart installs it, and the GitHub workflow uses the same set-up, so a
  laptop run and a [CI](../../glossary.md#ci) run match."

### Questions

- **Interview:** What does the scheduler do?
  <details><summary>Answer</summary>Picks a node for each new pod, from its resource requests and the nodes' free capacity.</details>
- **Coding:** List the pods in the `aiqa` namespace.
  <details><summary>Answer</summary>`kubectl get pods -n aiqa`</details>
- **Scenario:** A pod stays `Pending`. Where do you look?
  <details><summary>Answer</summary>`kubectl describe pod`: its events say why the scheduler could not place it.</details>

## Concept: pods, ReplicaSets and Deployments

### What it is

A **pod** is the smallest thing Kubernetes runs: one or more containers that share a network address.
A **ReplicaSet** keeps a set number of identical pods running. A **Deployment** manages ReplicaSets, so
you can change the image or settings and it rolls the change out pod by pod. **Probes** tell Kubernetes
when a pod is ready for traffic (readiness) or must be restarted (liveness).

### Why we need it

You rarely create pods directly: a pod that dies is gone. A Deployment says "keep one (or three) of
these running, with this image", and Kubernetes does, through crashes and updates.

### Simple explanation

```yaml
apiVersion: apps/v1
kind: Deployment
metadata: { name: order-service }
spec:
  replicas: 1 # how many pods
  selector: { matchLabels: { app: order-service } }
  template: # the pod to make
    metadata: { labels: { app: order-service } }
    spec:
      initContainers: # run first, to the end, before the main container
        - {
            name: wait-for-postgres,
            image: busybox:1.37,
            command: ['sh', '-c', 'until nc -z postgres 5432; do sleep 1; done'],
          }
      containers:
        - name: order-service
          image: aiqa/order-service:dev
          readinessProbe: { httpGet: { path: /health, port: 8080 } }
          resources:
            requests: { cpu: 200m, memory: 256Mi } # what the scheduler reserves
            limits: { memory: 1Gi } # the most it may use
```

`kubectl scale deployment order-service --replicas=3` makes three; the ReplicaSet adds two pods.

### Analogy

A Deployment is a shop's rota: "three cashiers on shift". If one goes home ill, the manager calls in
another. A new uniform (image) is handed out one cashier at a time, so the tills never all close.

### Diagram

```mermaid
flowchart LR
  D["Deployment order-service: replicas 3, image v2"] --> RS2["ReplicaSet (v2)"]
  D -. old .-> RS1["ReplicaSet (v1): scaled to 0"]
  RS2 --> P1[pod]
  RS2 --> P2[pod]
  RS2 --> P3[pod]
  P2 -- crashes --> RS2
  RS2 -- replaces it --> P4[new pod]
```

### Real-world example

A team's service started before its database was ready, exited, and Kubernetes restarted it with a
longer and longer pause ("CrashLoopBackOff"). Start-up took minutes. An init container that waits for the
database made the first start succeed.

### Enterprise and production example

Production Deployments set resource requests and limits, readiness and liveness probes, several replicas
across nodes, and rolling update settings. Tests check that scaling and rolling updates lose nothing.

### In this repository

- `templates/order-service.yaml`: a Deployment with init containers that wait for Postgres, MongoDB,
  Kafka and RabbitMQ. The service exits when a dependency is missing, and the comment says why. It has a
  readiness probe on `/health`, and resource requests and limits.
- `pnpm k8s:scale` (`scripts/k8s-scale.mjs`) sends the same burst of orders to one replica, then three,
  then three dropping to one, and checks every order is confirmed exactly once.
- `pnpm k8s:chaos` kills pods while orders arrive and checks the steady state after each fault.
- `k8s:up` sets the images' tags to their digest, so a rebuilt image rolls out.

### When to use it and when not to

- A Deployment for any long-running service.
- Init containers for "wait until X is reachable".
- Not a bare pod for anything that must survive a crash.

### Advantages and disadvantages

| Advantages                                           | Disadvantages                                                                |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| Crashed pods replaced; rolling updates; easy scaling | Probes and resources must be tuned, or pods flap                             |
| Desired replicas written down                        | Several replicas expose ordering and duplicate [bugs](../../glossary.md#bug) |

### Common mistakes

1. No readiness probe, so traffic reaches a pod that is still starting.
2. No resource requests, so the scheduler packs too many pods on one node.
3. Reusing an image tag, so a rebuilt image never rolls out.

### Best practices

- Readiness probe on a cheap health endpoint.
- Labels that match between the selector and the pod template.

### Production recommendations

Test scaling out and in under load, and kill pods on purpose (chaos testing). These find lost and
duplicated messages before customers do.

### Told three ways

- **To a junior engineer:** a Deployment keeps the pods you asked for running.
- **To a senior engineer:** Deployments over ReplicaSets, init containers for dependencies, readiness
  probes, requests and limits, digest tags so changes roll out.
- **In an interview:** "The order service is a Deployment whose init containers wait for its databases
  and Kafka, with a readiness probe on /health. We test it at one and three replicas and while scaling
  in under load, and kill pods during a chaos run, checking every order is confirmed exactly once."

### Questions

- **Interview:** Pod, ReplicaSet, Deployment: what does each add?
  <details><summary>Answer</summary>A pod runs containers; a ReplicaSet keeps N pods; a Deployment rolls changes through ReplicaSets.</details>
- **Coding:** Run three order-service pods.
  <details><summary>Answer</summary>`kubectl scale deployment order-service --replicas=3 -n aiqa`</details>
- **Scenario:** A pod is in `CrashLoopBackOff` because its database is not ready. Fix it.
  <details><summary>Answer</summary>An init container that waits for the database, or a service that retries at start-up.</details>

## Concept: Services, Ingress and namespaces

### What it is

Pods come and go, and their addresses change. A **Service** gives a stable name and address in front of
the pods with matching labels: `order-service:8080` inside the cluster. A `NodePort` Service also opens a
port on every node. An **Ingress** routes outside [HTTP](../../glossary.md#http) traffic to Services by host name or path. A
**namespace** is a named area of the cluster, so several environments can live side by side.

### Why we need it

Tests need one address that works whichever pod answers. Outside traffic (your browser, a test on your
laptop) needs a way in. And two [pull requests](../../glossary.md#pr)' environments must not see each other's data.

### Simple explanation

```yaml
apiVersion: v1
kind: Service
metadata: { name: order-service }
spec:
  type: NodePort
  selector: { app: order-service } # every pod with this label
  ports:
    - { name: http, port: 8080, nodePort: 30088 } # order-service:8080 inside, localhost:30088 outside
```

```bash
kubectl get svc -n aiqa                       # the Services
kubectl create namespace aiqa-pr-216          # a separate area
kubectl delete namespace aiqa-pr-216          # and everything in it
```

### Analogy

A Service is a shop's phone number: it rings whichever assistant is free. An Ingress is the receptionist
for the whole building, sending visitors to the right shop. A namespace is a separate floor.

### Diagram

```mermaid
flowchart LR
  LAP["your laptop: localhost:30088"] --> NP["NodePort on the kind node"]
  NP --> SVC["Service order-service:8080"]
  JOB["test Job pod"] --> SVC
  SVC --> P1[pod 1]
  SVC --> P2[pod 2]
  subgraph ns1 [namespace aiqa]
    SVC
    P1
    P2
    JOB
  end
  subgraph ns2 [namespace for one pull request]
    SVC2[its own order-service]
  end
```

### Real-world example

A test pointed at one pod's [IP address](../../glossary.md#ip-address). After the pod was replaced, every test failed with "connection
refused". Using the Service's name made the address survive restarts and scaling.

### Enterprise and production example

Production uses an Ingress (or a gateway) with [TLS](../../glossary.md#tls) for outside traffic and plain Services inside.
Preview environments are namespaces created for a pull request and deleted when it closes.

### In this repository

- Every service in the chart has a Service. Inside the cluster they are `postgres:5432`, `kafka:19092`,
  `order-service:8080` and so on. NodePorts (30xxx) reach them from your machine, as listed in the
  [README](../../glossary.md#readme)'s "What runs where". The 30xxx ports never clash with the Compose stack's.
- The chart has no Ingress: kind publishes the NodePorts on localhost, which is enough for one laptop.
- `pnpm k8s:preview` (`scripts/k8s-preview.mjs`) installs the stack for one pull request in a namespace
  of its own, runs suites in it, and deletes it. The `Kubernetes` workflow does this for pull requests
  that change the services or the chart.

### When to use it and when not to

- A Service for every set of pods something must reach.
- NodePort for a local cluster; an Ingress or load balancer for a shared one.
- A namespace per environment or pull request.

### Advantages and disadvantages

| Advantages                                            | Disadvantages                                                |
| ----------------------------------------------------- | ------------------------------------------------------------ |
| Stable names; load spread over replicas               | NodePorts are limited (30000 to 32767) and per node          |
| Namespaces keep environments apart and easy to delete | Namespaces do not isolate the network unless policies say so |

### Common mistakes

1. Using pod IP addresses in tests.
2. A Service selector that matches no pod's labels, so it has no endpoints.
3. Forgetting that names are per namespace.

### Best practices

- `kubectl get endpoints <service>` when a Service does not answer: no endpoints means no ready pods.
- One namespace per environment, deleted when done.

### Production recommendations

Put TLS at the Ingress, restrict traffic between namespaces with network policies, and give preview
namespaces a time limit so forgotten ones are cleaned up.

### Told three ways

- **To a junior engineer:** a Service is the stable address; a namespace is a separate area.
- **To a senior engineer:** label-selected Services, NodePorts for kind, no Ingress needed locally,
  namespace-per-pull-request previews.
- **In an interview:** "Every component has a Service, so test Jobs use names like order-service:8080
  and the laptop uses 30xxx NodePorts kind publishes. A pull request that changes the services gets its
  own namespace with the whole stack, the suites run there, and the namespace is deleted."

### Questions

- **Interview:** What does a Service's selector do?
  <details><summary>Answer</summary>Picks the pods, by label, that receive its traffic.</details>
- **Coding:** Delete a preview environment in namespace `aiqa-pr-216`.
  <details><summary>Answer</summary>`kubectl delete namespace aiqa-pr-216` (here `pnpm k8s:preview down 216`).</details>
- **Scenario:** A Service answers nothing though pods run. What do you check?
  <details><summary>Answer</summary>Its endpoints: the selector must match the pods' labels and the pods must be ready.</details>

## Exercises

1. From `templates/`, list every Deployment and the Service in front of it.
2. Explain why the order service has init containers but Postgres does not.

## Hands-on lab

Run `pnpm k8s:up`, then `kubectl get pods,svc -n aiqa --context kind-aiqa`. Delete the order-service pod
and watch a new one start with `kubectl get pods -w`. Stop with `pnpm k8s:stop`.

## Mini project

Write a Deployment and a NodePort Service for a small web app of your own, with a readiness probe and
resource requests, and apply it to a kind cluster.

## Quiz

1. What stores the desired state? <details><summary>Answer</summary>etcd, through the API server.</details>
2. What replaces a crashed pod? <details><summary>Answer</summary>Its ReplicaSet's controller.</details>
3. Why no Ingress in this chart? <details><summary>Answer</summary>kind publishes the NodePorts on localhost.</details>

## Flashcards

| Front         | Back                                          |
| ------------- | --------------------------------------------- |
| Control plane | API server, etcd, scheduler, controllers      |
| Pod           | One or more containers sharing an address     |
| Deployment    | Keeps N pods of a template; rolls out changes |
| Service       | Stable name and address for labelled pods     |
| Namespace     | A named area of the cluster                   |

## Summary

A cluster's control plane keeps reality equal to the desired state you describe, and its scheduler
places pods on worker nodes. Deployments keep the right pods running and roll out changes; Services give
them stable names; namespaces keep environments apart.

## Revision

In a week, draw the control plane and a node from memory, and explain what happens when a pod crashes.

## See also

- Next in the course: Kubernetes 2, Jobs, configuration, storage and [Playwright](../../glossary.md#playwright) in the cluster.
- `infrastructure/kubernetes/README.md`.
