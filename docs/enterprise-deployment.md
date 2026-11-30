# Enterprise deployment

How to run the platform for a team on shared infrastructure, rather than on one laptop. The Helm
chart in `infrastructure/kubernetes/aiqa-stack` is the starting point: it already installs the
whole stack, the web app and the test Jobs. It is tuned for a local kind cluster, though, so this page
lists, honestly, what a shared cluster needs changed and why.

## What the chart assumes today, and what to change

| Area      | Today (local kind cluster)                            | For a shared cluster                                                                                                                   |
| --------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Images    | built locally, loaded into kind (`aiqa/*:dev`)        | pushed to your registry with a version tag; `images.*` in your values file points at them                                              |
| Exposure  | NodePorts 30088 to 30333 on the node                  | `ClusterIP` services behind an Ingress with TLS; only the web app, Grafana and the API exposed                                         |
| Data      | `emptyDir`: every restart starts empty                | the system under test keeps disposable data; run history and Grafana get a PersistentVolumeClaim, or use managed Postgres              |
| Secrets   | test credentials in the Compose file and realm export | a Kubernetes Secret per credential, filled by your secret store (Vault, Azure Key Vault, AWS Secrets Manager) through External Secrets |
| Sign-in   | a local Keycloak realm with test users                | Keycloak federated to your identity provider (Entra ID, Okta) over OIDC or SAML; roles from your groups                                |
| Results   | written to the laptop through a host mount            | written to object storage or a PVC, and the run history pushed to a shared store                                                       |
| Model     | Ollama on the laptop, CPU only                        | one GPU node running Ollama or vLLM for the team, or a hosted provider through the AI SDK, with a budget                               |
| Isolation | one namespace                                         | a namespace per team or environment, network policies between them, RBAC that lets CI create only Jobs                                 |
| CI        | Jenkins and an Azure DevOps agent on the laptop       | runners inside the cluster (Jenkins Kubernetes agents, Azure DevOps scale-set agents, GitHub runner controller)                        |

## A starting values file

```yaml
# values-team.yaml: install with
#   helm upgrade --install aiqa infrastructure/kubernetes/aiqa-stack -n qa-team -f values-team.yaml
images:
  orderService: registry.example.com/aiqa/order-service:1.0.0
  tests: registry.example.com/aiqa/tests:1.0.0
  web: registry.example.com/aiqa/web:1.0.0
playwrightServer:
  resources:
    requests: { cpu: '2', memory: 4Gi } # all three browsers at once need room
  shmSize: 2Gi
web:
  agentProvider: openai-compatible # or ollama, pointing at the team's model service
```

`registry.example.com` stands for your own registry. The chart does not yet template an Ingress or
PersistentVolumeClaims: those are planned, and until then they are added as your own manifests next to
the release.

## Sizing

Not yet measured on shared hardware. What is known from the laptop: the whole stack, one UI Job and
the Android emulator fit inside a 12 GB Docker VM with 6 CPUs; the chart asks 1 CPU and 2 GB for the
shared browser server. Give a load test its own node, so the load generator does not compete with the
service it measures, and size the rest from Grafana's node dashboards during a real run.

## Before you call it production

- [ ] Images come from your registry, signed, with a software bill of materials
- [ ] No credential in a file or a values file; every one from the secret store
- [ ] TLS on every exposed endpoint; network policies between namespaces
- [ ] Sign-in through your identity provider; viewer and admin roles mapped to real groups
- [ ] Run history and dashboards on persistent storage, with a backup
- [ ] Load and security tests aimed only at systems your team owns
- [ ] The model's cost and data handling agreed with whoever owns those policies

See also: [CI/CD set-up](setup/ci-cd.md), the [architecture](architecture.md), and
[`infrastructure/kubernetes/README.md`](../infrastructure/kubernetes/README.md).
