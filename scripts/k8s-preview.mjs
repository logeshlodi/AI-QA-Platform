// Preview environments: the stack for one pull request in a namespace of its own (Phase 12, I4).
//
//   pnpm k8s:preview up <pr>                 install the stack in aiqa-pr-<pr> (makes the cluster if needed)
//   pnpm k8s:preview test <pr> <suite> [args]   a suite as a Job in that namespace (as pnpm k8s:test)
//   pnpm k8s:preview down <pr>               delete the namespace and everything in it
//   pnpm k8s:preview prune                   delete the namespaces of pull requests no longer open
//
// CI (kubernetes.yml) makes one on each pull request that changes the services or the chart, runs
// the data suite and the UI smoke tests in it, and deletes it. On the laptop's cluster a preview
// stays beside the main stack until `prune` finds its pull request merged or closed.
//
// Node ports are cluster-wide, so each preview takes its own block of them, 50 apart from 30500 on,
// chosen by the pull request's number. The stack inside reaches them the way the main stack reaches
// its own (Keycloak's issuer is localhost:<port> on the node); only the main stack's ports are also
// published on the laptop's localhost.

/** The chart's nodePorts keys, in the order each preview's block hands them out. */
export const NODE_PORT_KEYS = [
  'orderService',
  'orderMetrics',
  'postgres',
  'mongo',
  'kafka',
  'prometheus',
  'pushgateway',
  'grafana',
  'playwright',
  'keycloak',
  'web',
];
const FIRST_BLOCK = 30500;
const BLOCK = 50;
const BLOCKS = 40; // 30500 + 40 x 50 stays below 32767, the top of Kubernetes' node port range

/** The pull request's number, or an error that says what was given. */
export function pullRequestNumber(value) {
  const pr = Number(value);
  if (!Number.isInteger(pr) || pr < 1) throw new Error(`A pull request number, not "${value ?? ''}".`);
  return pr;
}

export const previewNamespace = (pr) => `aiqa-pr-${pullRequestNumber(pr)}`;

/** The block of node ports a pull request's preview uses, so two previews and the main stack never clash. */
export function previewNodePorts(pr) {
  const first = FIRST_BLOCK + (pullRequestNumber(pr) % BLOCKS) * BLOCK;
  return Object.fromEntries(NODE_PORT_KEYS.map((key, i) => [key, first + i]));
}

/** Helm --set arguments for a preview's node ports. */
export const previewSetArgs = (pr) =>
  Object.entries(previewNodePorts(pr)).flatMap(([key, port]) => ['--set', `nodePorts.${key}=${port}`]);

/** The preview namespaces among `kubectl get namespaces -o name` output, with their pull requests. */
export function previewsIn(namespaceList) {
  return namespaceList
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^namespace\//, ''))
    .map((name) => ({ name, pr: Number(name.match(/^aiqa-pr-(\d+)$/)?.[1]) }))
    .filter((p) => Number.isInteger(p.pr) && p.pr > 0);
}

/** Another preview already holding the same block of ports, if there is one. */
export function portClash(pr, existing) {
  const mine = previewNodePorts(pr).orderService;
  return existing.find((p) => p.pr !== pr && previewNodePorts(p.pr).orderService === mine);
}
