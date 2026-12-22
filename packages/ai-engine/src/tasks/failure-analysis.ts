// Failure analysis: sorts a failed test into environment, locator, assertion or flaky, by rules and
// then a model.
import { z } from 'zod';
import { completeJson } from '../json';
import { prompts } from '../prompts';
import type { LlmProvider } from '../provider';

export type FailureCategory = 'product' | 'test' | 'environment' | 'flaky' | 'unknown';

export interface FailureInput {
  errorMessage: string;
  consoleErrors?: string[];
  failedRequests?: string[];
  /** True when the same test passed on a retry in the same run. */
  passedOnRetry?: boolean;
}

export interface FailureVerdict {
  category: FailureCategory;
  reason: string;
  source: 'rules' | 'model';
}

/** Exported so the Allure categories (allurerc.mjs) can be checked against them. */
export const ENVIRONMENT = /net::ERR_|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|\b50[234]\b|target-down/i;
export const LOCATOR =
  /strict mode violation|waiting for (locator|getBy)|locator\.\w+: Timeout|element is not (visible|enabled|attached)/i;
/**
 * The same assertion rule as a pattern, for Allure's categories (allurerc.mjs), which take a regex.
 * Our own code calls isAssertionFailure, which matches the same messages without backtracking.
 */
export const ASSERTION = /expect\(.*\)\.(not\.)?to\w+|Expected.*\n?.*Received/i;

/**
 * An expect(...).toX matcher failed, or "Expected" is followed by "Received" on the same or the next
 * line. String search rather than a backtracking regex, so it stays linear on any message.
 */
export function isAssertionFailure(message: string): boolean {
  const text = message.toLowerCase();
  const call = text.indexOf('expect(');
  if (call >= 0 && /\)\.(?:not\.)?to\w/.test(text.slice(call))) return true;
  for (let e = text.indexOf('expected'); e >= 0; e = text.indexOf('expected', e + 1)) {
    const r = text.indexOf('received', e + 'expected'.length);
    if (r < 0) return false;
    const between = text.slice(e, r);
    if (between.indexOf('\n') === between.lastIndexOf('\n')) return true; // at most one line break
  }
  return false;
}

/** Deterministic rules first: free, instant, and explainable. */
export function classifyByRules(input: FailureInput): FailureVerdict | undefined {
  const rule = (category: FailureCategory, reason: string): FailureVerdict => ({
    category,
    reason,
    source: 'rules',
  });
  if (input.passedOnRetry) return rule('flaky', 'The test passed on retry within the same run.');
  const haystack = [input.errorMessage, ...(input.failedRequests ?? [])].join('\n');
  if (ENVIRONMENT.test(haystack))
    return rule('environment', 'A network or server error occurred; the target may be down.');
  if (LOCATOR.test(input.errorMessage))
    return rule('test', 'A locator did not resolve; the page structure or the locator changed.');
  if (isAssertionFailure(input.errorMessage))
    return rule('product', 'An assertion on application behaviour failed.');
  return undefined;
}

const verdictSchema = z.object({
  category: z.enum(['product', 'test', 'environment', 'flaky']),
  reason: z.string().min(1).max(300),
});

/** Rules decide when they can; the model is asked only for what rules cannot classify. */
export async function analyzeFailure(input: FailureInput, provider?: LlmProvider): Promise<FailureVerdict> {
  const byRules = classifyByRules(input);
  if (byRules) return byRules;
  if (provider && (await provider.isAvailable())) {
    const answer = await completeJson(
      provider,
      {
        system: prompts.failure.system,
        prompt: prompts.failure.user(
          input.errorMessage,
          input.consoleErrors ?? [],
          input.failedRequests ?? [],
        ),
      },
      verdictSchema,
    );
    if (answer) return { ...answer, source: 'model' };
  }
  return {
    category: 'unknown',
    reason: 'No rule matched and no model verdict was available.',
    source: 'rules',
  };
}
