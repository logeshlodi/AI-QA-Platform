import { higherIsBetter } from './metrics';

/**
 * Run-to-run comparison that flags a real regression and lets noise through. Each metric of this run
 * is compared with the same profile's earlier runs by a robust z-score, (value - median) / (1.4826 x
 * MAD): the median absolute deviation ignores one wild run the way a standard deviation does not.
 * A metric is a regression only when it is both unusual (z over 3) and materially worse (over 10%
 * past the median), so a 2 ms wobble on a 20 ms endpoint never fires, and a slow drift does once it
 * leaves the band. Needs 5 earlier runs; with fewer it says so instead of guessing.
 */
export interface Verdict {
  metric: string;
  value: number;
  median: number;
  z: number;
  change: number;
  regression: boolean;
}

export const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

export function compareRun(
  current: Record<string, number>,
  earlier: Record<string, number>[],
  { minRuns = 5, z = 3, material = 0.1 } = {},
): { verdicts: Verdict[]; enoughHistory: boolean } {
  const verdicts: Verdict[] = [];
  for (const [metric, value] of Object.entries(current)) {
    const past = earlier.map((r) => r[metric]).filter((v): v is number => typeof v === 'number');
    if (past.length < minRuns) continue;
    const med = median(past);
    const mad = median(past.map((v) => Math.abs(v - med))) * 1.4826;
    // A metric that never moved (MAD 0) uses 5% of its median as its spread, so one change is not infinite.
    const spread = mad || Math.abs(med) * 0.05 || 1;
    const sign = higherIsBetter(metric) ? -1 : 1;
    const score = (sign * (value - med)) / spread;
    const change = med === 0 ? (value === 0 ? 0 : Infinity) : (sign * (value - med)) / Math.abs(med);
    verdicts.push({
      metric,
      value,
      median: med,
      z: score,
      change,
      regression: score > z && change > material,
    });
  }
  return { verdicts, enoughHistory: verdicts.length > 0 };
}

export function formatComparison(profile: string, result: ReturnType<typeof compareRun>): string {
  if (!result.enoughHistory)
    return `${profile}: fewer than 5 earlier runs of this profile; nothing to compare yet.`;
  const bad = result.verdicts.filter((v) => v.regression);
  const lines = bad.map(
    (v) =>
      `  REGRESSION ${v.metric}: ${v.value} against a usual ${v.median} (${(v.change * 100).toFixed(0)}% worse, z ${v.z.toFixed(1)})`,
  );
  return bad.length
    ? `${profile}: ${bad.length} regression(s) against the earlier runs:\n${lines.join('\n')}`
    : `${profile}: no regression; ${result.verdicts.length} metrics within their usual range.`;
}
