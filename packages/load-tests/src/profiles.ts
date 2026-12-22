/**
 * Every load profile: which k6 script runs it, how long it takes, what passes it, where it runs,
 * and what the runner does around it (stopping a dependency, seeding data, counting lost orders).
 * `pnpm perf:load <profile>`; `pnpm perf:load --list` prints this table.
 */
export interface Chaos {
  /** docker compose service to stop, and when (seconds after k6 starts), for how long. */
  service: 'kafka' | 'postgres';
  atS: number;
  forS: number;
}

export interface Profile {
  name: string;
  script: string;
  /** The shape, in one line. */
  shape: string;
  /** What passing proves, and the gate. */
  gate: string;
  /** Rough minutes, for CI time limits. */
  minutes: number;
  /** Where it runs by default (docs and pipelines). */
  runs: string;
  chaos?: Chaos[];
  /** Seed a million orders first (volume). */
  seed?: 'volume';
  /** After the run, every order k6 saw accepted must be in the database: lost_orders = 0. */
  lostCheck?: boolean;
  /** Compare the first and last 15 minutes and the service's memory (soak). */
  soak?: boolean;
  /** The compose service that runs it: k6, or k6-kafka (k6 built with xk6-kafka). */
  service?: 'k6' | 'k6-kafka';
  /** Only in the Kubernetes cluster (pnpm k8s:test load <profile>). */
  clusterOnly?: boolean;
}

export const PROFILES: Profile[] = [
  {
    name: 'smoke',
    script: 'order-flow.js',
    shape: '2 orders/s, 30 s',
    gate: 'every endpoint within its SLO, 0 errors',
    minutes: 1,
    runs: 'every CI run',
  },
  {
    name: 'pr',
    script: 'order-flow.js',
    shape: '5 orders/s, 1 min, full traffic mix',
    gate: 'every endpoint within its SLO',
    minutes: 2,
    runs: 'every pull request',
  },
  {
    name: 'load',
    script: 'order-flow.js',
    shape: 'ramp to 20 orders/s, hold 2 min',
    gate: 'p95 within SLO, errors under 1%',
    minutes: 4,
    runs: 'Jenkins weekly; Azure DevOps at random',
  },
  {
    name: 'stress',
    script: 'order-flow.js',
    shape: 'ramp past normal to 150 orders/s',
    gate: 'no errors, no lost orders (latency recorded)',
    minutes: 5,
    runs: 'Jenkins weekly; Azure DevOps at random',
    lostCheck: true,
  },
  {
    name: 'spike',
    script: 'order-flow.js',
    shape: '2 to 20 orders/s in 10 s, 30 s, back down',
    gate: 'no lost orders; within SLO 60 s after the spike',
    minutes: 4,
    runs: 'Jenkins weekly; Azure DevOps at random',
  },
  {
    name: 'soak',
    script: 'order-flow.js',
    shape: '12 orders/s for 2 h',
    gate: 'memory growth over the second half (after the 40-minute warm-up) under 10%, p95 drift under 20%',
    minutes: 125,
    runs: 'cluster or laptop, weekly',
    soak: true,
  },
  {
    name: 'breakpoint',
    script: 'order-flow.js',
    shape: '+10 orders/s every 30 s until it fails',
    gate: 'records breakpoint_rate, trended',
    minutes: 16,
    runs: 'cluster or laptop, weekly',
  },
  {
    name: 'volume',
    script: 'order-flow.js',
    shape: '1,000,000 orders seeded; reads, history pages, new orders',
    gate: 'reads and pages within SLO at that size',
    minutes: 6,
    runs: 'Jenkins weekly; Azure DevOps at random',
    seed: 'volume',
  },
  {
    name: 'deps',
    script: 'order-flow.js',
    shape: '10 orders/s, 5 min; Kafka then Postgres stopped 30 s each',
    gate: 'no lost orders; within SLO a minute after recovery',
    minutes: 8,
    runs: 'Jenkins weekly; Azure DevOps at random',
    lostCheck: true,
    chaos: [
      { service: 'kafka', atS: 60, forS: 30 },
      { service: 'postgres', atS: 150, forS: 30 },
    ],
  },
  {
    name: 'closed',
    script: 'order-flow.js',
    shape: '20 looping customers with think time and pacing',
    gate: 'within SLO (compare throughput with load)',
    minutes: 3,
    runs: 'Jenkins weekly; Azure DevOps at random',
  },
  {
    name: 'http2',
    script: 'order-flow.js',
    shape: '5 orders/s through the TLS edge',
    gate: 'over HTTP/2, within SLO',
    minutes: 2,
    runs: 'Jenkins weekly; Azure DevOps at random',
  },
  {
    name: 'grpc',
    script: 'grpc-flow.js',
    shape: '10 orders/s: PlaceOrder + WatchOrder stream',
    gate: 'PlaceOrder p95 < 300 ms, decided p95 < 2 s',
    minutes: 3,
    runs: 'Jenkins weekly; Azure DevOps at random',
  },
  {
    name: 'ws',
    script: 'ws-flow.js',
    shape: '10 orders/s followed on a WebSocket',
    gate: 'decided p95 < 2 s, connect p95 < 200 ms',
    minutes: 3,
    runs: 'Jenkins weekly; Azure DevOps at random',
  },
  {
    name: 'rabbitmq',
    script: 'rabbitmq-flow.js',
    shape: '5 notifications/s + 50 publishes/s (STOMP)',
    gate: 'notified p95 < 2.5 s, publish receipt p95 < 100 ms',
    minutes: 3,
    runs: 'Jenkins weekly; Azure DevOps at random',
  },
  {
    name: 'kafka',
    script: 'kafka-produce.js',
    shape: '100 orders/s written straight to orders.placed',
    gate: 'write p95 < 100 ms, no lost orders',
    minutes: 4,
    runs: 'Jenkins weekly; Azure DevOps at random',
    lostCheck: true,
    service: 'k6-kafka',
  },
  {
    name: 'browser',
    script: 'browser-load.js',
    shape: '2 to 4 browser users on the web app (BROWSER_USERS)',
    gate: 'Web Vitals within budget',
    minutes: 4,
    runs: 'cluster, nightly',
    clusterOnly: true,
  },
];

/**
 * What `random` can pick: every profile that fits a pipeline run on the laptop. Not breakpoint and soak
 * (they push to failure or take two hours) and not the cluster-only ones.
 */
export const RANDOM_PROFILES = PROFILES.filter(
  (p) => !p.clusterOnly && p.name !== 'breakpoint' && p.name !== 'soak',
);

/** One of RANDOM_PROFILES; `random` returns 0 up to 1, as Math.random does. */
export const pickProfile = (random: () => number = Math.random): Profile =>
  RANDOM_PROFILES[Math.floor(random() * RANDOM_PROFILES.length)]!;

export const profileNamed = (name: string) => PROFILES.find((p) => p.name === name);

export function profileTable(): string {
  const rows = PROFILES.map(
    (p) => `  ${p.name.padEnd(11)} ${p.shape}\n  ${''.padEnd(11)} gate: ${p.gate}; ${p.runs}`,
  );
  return `Load profiles (pnpm perf:load <profile>, or random):\n${rows.join('\n')}`;
}
