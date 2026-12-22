# Kubernetes

Two chapters on Kubernetes for testers, with this repository's Helm chart and kind cluster as the
examples: how a cluster works, then how the test suites and Playwright run inside it. Start after the
[Docker course](../docker/README.md).

| #   | Chapter                                                                             | Covers                                                                                         |
| --- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | [Clusters, pods, Deployments and Services](01-clusters-pods-services.md)            | control plane, scheduler, nodes, pods, ReplicaSets, Deployments, Services, Ingress, namespaces |
| 2   | [Jobs, configuration, storage and Playwright](02-jobs-config-storage-playwright.md) | Jobs, CronJobs, the Playwright browser server, ConfigMaps, Secrets, volumes, PV and PVC        |
