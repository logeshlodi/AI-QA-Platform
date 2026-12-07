import type { TestInfo } from '@playwright/test';
import { againstKnown, describe, type Finding } from './analyse';

/** Reviewed findings that are accepted for now: key to the reason (and who reviewed it). */
export type Known = Record<string, string>;

/**
 * Records a check's findings on the test and returns the new ones (the spec fails on those).
 * Every finding goes into a `ux-findings` JSON attachment, which the UX scorecard reads; known ones
 * become annotations; a known one no longer found becomes a `ux-fixed` annotation, a prompt to take
 * it off the list.
 */
export async function recordFindings(
  testInfo: TestInfo,
  findings: Finding[],
  known: Known = {},
  /** The checks that ran (a check with no findings still clears its fixed known entries). */
  ran: string[] = [...new Set(findings.map((f) => f.check))],
): Promise<string> {
  const split = againstKnown(findings, known);
  await testInfo.attach('ux-findings', {
    body: JSON.stringify(
      { ran, findings, new: split.new.map((f) => f.key), known: split.known.map((f) => f.key) },
      null,
      2,
    ),
    contentType: 'application/json',
  });
  for (const f of split.known)
    testInfo.annotations.push({ type: 'ux-known', description: `${f.key}: ${known[f.key]}` });
  const checks = new Set(ran);
  for (const key of split.fixed.filter((k) => checks.has(k.split(':')[0]!)))
    testInfo.annotations.push({ type: 'ux-fixed', description: key });
  return describe(split.new);
}
