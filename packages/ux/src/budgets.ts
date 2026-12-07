import type { Page } from '@playwright/test';
import { finding, type Finding } from './analyse';

/** Google's "good" lines: layout shift under 0.1, a response to input within 200 ms. */
export const UX_BUDGETS = { cls: 0.1, inpMs: 200 } as const;

export interface Vitals {
  /** Layout shift not caused by the user, summed over the page's life so far. */
  cls: number;
  /** The slowest response to a click or key press (ms), the page's INP when interactions are few. */
  inpMs?: number;
}

/**
 * Starts measuring before the page loads: call before page.goto. Observers record layout shifts and
 * input events into window.__aiqaVitals, which readVitals reads.
 */
export async function observeVitals(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const vitals = { cls: 0, inpMs: undefined as number | undefined };
    (window as unknown as { __aiqaVitals: typeof vitals }).__aiqaVitals = vitals;
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[])
          if (!e.hadRecentInput) vitals.cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & { interactionId?: number })[])
          if (e.interactionId) vitals.inpMs = Math.max(vitals.inpMs ?? 0, e.duration);
      }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
    } catch {
      // A browser without these entry types (WebKit, Firefox for layout shift): nothing is measured.
    }
  });
}

export function readVitals(page: Page): Promise<Vitals | undefined> {
  return page.evaluate(() => (window as unknown as { __aiqaVitals?: Vitals }).__aiqaVitals);
}

/** Findings for a page over its budgets; `flow` names the page or interaction measured. */
export function budgetFindings(flow: string, vitals: Vitals | undefined, budgets = UX_BUDGETS): Finding[] {
  if (!vitals) return [finding('budgets', 'measured', flow, 'no Web Vitals were recorded')];
  return [
    ...(vitals.cls > budgets.cls
      ? [finding('budgets', 'cls', flow, `layout shift ${vitals.cls.toFixed(3)}, budget ${budgets.cls}`)]
      : []),
    ...(vitals.inpMs !== undefined && vitals.inpMs > budgets.inpMs
      ? [
          finding(
            'budgets',
            'inp',
            flow,
            `slowest response ${Math.round(vitals.inpMs)} ms, budget ${budgets.inpMs} ms`,
          ),
        ]
      : []),
  ];
}
