/**
 * A capacity-planning note from the breakpoint and soak (or load) runs, by Little's law: the number
 * of orders in flight L equals the arrival rate X times the time each one takes R (L = X x R). Users
 * are the same law with each user's think time Z added: users = X x (R + Z).
 *
 *   pnpm perf:capacity [--think <seconds>] [--headroom <0..1>]
 */
export interface CapacityInput {
  /** Highest order rate still confirmed within objective (breakpoint_rate). */
  breakpointRate: number;
  /** End-to-end p95 at normal traffic, in ms (soak, or load). */
  normalP95Ms: number;
  /** Seconds a user spends between orders (browsing, thinking). */
  thinkS: number;
  /** Share of the breakpoint to plan for, leaving the rest for spikes. */
  headroom: number;
}

export function capacity({ breakpointRate, normalP95Ms, thinkS, headroom }: CapacityInput) {
  const safeRate = breakpointRate * headroom;
  const r = normalP95Ms / 1000;
  return {
    safeRate,
    inFlightAtSafe: safeRate * r,
    usersAtSafe: Math.floor(safeRate * (r + thinkS)),
    usersAtBreakpoint: Math.floor(breakpointRate * (r + thinkS)),
    ordersPerHourAtSafe: Math.floor(safeRate * 3600),
  };
}

export function capacityNote(input: CapacityInput & { source: string; at: string }): string {
  const c = capacity(input);
  return [
    `# Capacity note (${input.at})`,
    '',
    `From ${input.source}. Little's law: orders in flight L = X x R; users = X x (R + Z).`,
    '',
    '| Measure | Value |',
    '| --- | --- |',
    `| Breakpoint: highest rate still within objective | ${input.breakpointRate.toFixed(1)} orders/s |`,
    `| End-to-end p95 at normal traffic (R) | ${input.normalP95Ms.toFixed(0)} ms |`,
    `| Plan at ${(input.headroom * 100).toFixed(0)}% of the breakpoint (X) | ${c.safeRate.toFixed(1)} orders/s, ${c.ordersPerHourAtSafe.toLocaleString('en-US')} an hour |`,
    `| Orders in flight at that rate (L) | ${c.inFlightAtSafe.toFixed(1)} |`,
    `| Users at that rate, ${input.thinkS} s think time each (Z) | ${c.usersAtSafe.toLocaleString('en-US')} |`,
    `| Users at the breakpoint | ${c.usersAtBreakpoint.toLocaleString('en-US')} |`,
    '',
    'Valid for this machine and this deployment only: the numbers move with CPU, the Postgres pool and',
    'Kafka partitions. Re-run breakpoint and soak after any of those change.',
    '',
  ].join('\n');
}
