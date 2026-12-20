// Other browsers once green (Phase 12, I8): `aiqa automate --run --browsers all` runs the spec in
// Firefox and WebKit after the Chromium run and fix loop has passed. These runs fix nothing: a spec
// that fails in another browser goes back to the person with that browser's error and evidence.
import type { SpecRunner, SpecRunResult } from './run-fix';

/** The browsers besides Chromium, as the UI framework's Playwright projects name them. */
export const OTHER_BROWSERS = ['firefox', 'webkit'] as const;
export type OtherBrowser = (typeof OTHER_BROWSERS)[number];

/** One run in another browser, as the evidence pack shows it. */
export interface BrowserRun {
  browser: OtherBrowser;
  status: SpecRunResult['status'];
  error?: string;
  evidence: SpecRunResult['evidence'];
  durationMs?: number;
}

/**
 * `--browsers`: chromium (the default: no other browser), all, or a comma-separated list of the
 * others. Chromium always runs first, so naming it in a list is allowed and changes nothing.
 */
export function otherBrowsers(option: string | undefined): OtherBrowser[] {
  const given = (option ?? 'chromium').toLowerCase().trim();
  if (given === 'all') return [...OTHER_BROWSERS];
  const names = given
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const unknown = names.filter((n) => n !== 'chromium' && !(OTHER_BROWSERS as readonly string[]).includes(n));
  if (unknown.length)
    throw new RangeError(
      `--browsers takes chromium, all, or a list of ${OTHER_BROWSERS.join(' and ')}, not ${unknown.join(', ')}.`,
    );
  return OTHER_BROWSERS.filter((b) => names.includes(b));
}

/** Runs the passed code once in each browser, one after the other. A runner that throws counts as a failed run. */
export async function runInBrowsers(
  code: string,
  browsers: readonly OtherBrowser[],
  runnerFor: (browser: OtherBrowser) => SpecRunner,
): Promise<BrowserRun[]> {
  const runs: BrowserRun[] = [];
  for (const browser of browsers) {
    let result: SpecRunResult;
    try {
      result = await runnerFor(browser)(code, 1);
    } catch (error) {
      result = { status: 'failed', error: (error as Error).message, evidence: {} };
    }
    runs.push({
      browser,
      status: result.status,
      ...(result.error ? { error: result.error } : {}),
      evidence: result.evidence,
      ...(result.durationMs === undefined ? {} : { durationMs: result.durationMs }),
    });
  }
  return runs;
}

/** The first browser run that did not pass, if any. */
export const failedBrowser = (runs: readonly BrowserRun[] | undefined) =>
  runs?.find((r) => r.status !== 'passed');
