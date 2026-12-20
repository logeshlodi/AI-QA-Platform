import { detectFlaky, summarize } from './analysis';
import type { RunRecord, StoredRun } from './types';

/** The product of every run recorded before runs carried one, and of runs that name none. */
export const DEFAULT_PRODUCT = 'ai-qa-platform';

/** Letters, digits, dot, dash and underscore, starting with a letter or digit: safe in a URL and a file. */
const PRODUCT_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

/** A product name as given (AIQA_PRODUCT, --product, ?product=), checked; undefined when empty. */
export function productName(value: string | undefined): string | undefined {
  const name = value?.trim();
  if (!name) return undefined;
  if (!PRODUCT_NAME.test(name))
    throw new Error(
      `"${name}" is not a product name: use letters, digits, dot, dash or underscore (up to 64), e.g. storefront.`,
    );
  return name;
}

/** The product a run belongs to. */
export const productOf = (run: RunRecord | StoredRun): string =>
  ('run' in run ? run.run.product : run.product) || DEFAULT_PRODUCT;

/** Every product in the history, sorted. */
export const productsOf = (runs: readonly StoredRun[]): string[] =>
  [...new Set(runs.map((r) => productOf(r)))].sort((a, b) => a.localeCompare(b));

/** The runs of one product; all of them when no product is named. */
export const runsOfProduct = <T extends StoredRun>(runs: readonly T[], product?: string): T[] =>
  product ? runs.filter((r) => productOf(r) === product) : [...runs];

/** A heal the self-healing engine recorded: which test it was for, and whether it healed. */
export interface HealFact {
  testId: string;
  outcome: 'healed' | 'refused';
}

/** One product's figures, side by side with the others' on the products page and in `aiqa products`. */
export interface ProductAnalytics {
  product: string;
  runs: number;
  suites: string[];
  lastRunAt: string;
  /** Share of executed tests that ended green, over all its runs, 0 to 100. */
  passRate: number;
  /** Runs with no failed test, 0 to 100. */
  greenRuns: number;
  flakyTests: number;
  /** Failed tests (their last attempt) by the category triage gave them, most frequent first. */
  failures: { category: string; count: number }[];
  /** Heals recorded for this product's tests: a heal belongs to the product whose runs hold its test. */
  heals: { healed: number; refused: number };
}

const percent = (part: number, whole: number) => (whole === 0 ? 100 : Math.round((part / whole) * 1000) / 10);
const isFailure = (status: string) =>
  status === 'failed' || status === 'timedOut' || status === 'interrupted';

/** Every product's figures, the product with the most recent run first. */
export function productAnalytics(
  runs: readonly StoredRun[],
  heals: readonly HealFact[] = [],
): ProductAnalytics[] {
  return productsOf(runs)
    .map((product): ProductAnalytics => {
      const own = runsOfProduct(runs, product).sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt));
      const summaries = own.map(summarize);
      const executed = summaries.reduce((n, s) => n + s.passed + s.flaky + s.failed, 0);
      const green = summaries.reduce((n, s) => n + s.passed + s.flaky, 0);
      const categories = new Map<string, number>();
      for (const r of own) {
        const last = new Map<string, (typeof r.results)[number]>();
        for (const x of r.results) {
          const key = `${x.testId}:${x.project}`;
          if ((last.get(key)?.retry ?? -1) < x.retry) last.set(key, x);
        }
        for (const x of last.values())
          if (isFailure(x.status)) {
            const category = x.failureCategory ?? 'unknown';
            categories.set(category, (categories.get(category) ?? 0) + 1);
          }
      }
      const tests = new Set(own.flatMap((r) => r.results.map((x) => x.testId)));
      const mine = heals.filter((h) => tests.has(h.testId));
      return {
        product,
        runs: own.length,
        suites: [...new Set(own.map((r) => r.run.suite))].sort((a, b) => a.localeCompare(b)),
        lastRunAt: own.at(-1)!.run.startedAt,
        passRate: percent(green, executed),
        greenRuns: percent(summaries.filter((s) => s.failed === 0).length, own.length),
        flakyTests: detectFlaky(own).length,
        failures: [...categories.entries()]
          .map(([category, count]) => ({ category, count }))
          .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
        heals: {
          healed: mine.filter((h) => h.outcome === 'healed').length,
          refused: mine.filter((h) => h.outcome === 'refused').length,
        },
      };
    })
    .sort((a, b) => b.lastRunAt.localeCompare(a.lastRunAt));
}
