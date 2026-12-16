// Checks a spec generated from a test case must pass before any browser opens (Phase 11, Sprint A4):
// the review rules (no fixed waits, role locators, no secrets), the allowed demo sites, and the
// step-to-assertion map. They are plain code, so a spec that breaks one goes back to the model with
// the reason instead of being run. Type-check and lint come after, in the command that writes the file.
import type { SpecCheck } from '../generator/agent';
import { reviewByRules } from '../review/rules';
import { assertionMap, assertionMapProblems } from './assertions';
import type { TargetRef } from './map';
import type { TestCase } from './schema';

export interface PreRunOptions {
  /** The demo sites this repository may test; any other address is refused. */
  targets: readonly TargetRef[];
  /** The site the mapping chose; the spec's test.use({ targetName }) must name it. */
  target?: TargetRef;
}

/** Every problem with a generated spec that can be found without running it, one line each. */
export function preRunProblems(file: string, code: string, tc: TestCase, options: PreRunOptions): string[] {
  const problems: string[] = [];
  // The review rules are the team's own; a generated spec may not switch one off for itself.
  if (/review-ok/.test(code))
    problems.push('Remove the review-ok marker: a generated spec may not opt out of a review rule.');
  for (const f of reviewByRules(file, code))
    if (f.severity !== 'consider') problems.push(`line ${f.line}: ${f.message} (${f.rule})`);
  if (/\btest\.(only|skip|fixme)\s*\(/.test(code))
    problems.push('Remove test.only, test.skip or test.fixme.');

  const allowed = new Set(options.targets.map((t) => new URL(t.baseUrl).origin));
  for (const m of code.matchAll(/\bhttps?:\/\/[^\s'"`)]+/g)) {
    let origin: string;
    try {
      origin = new URL(m[0]).origin;
    } catch {
      continue;
    }
    if (!allowed.has(origin))
      problems.push(
        `${m[0]} is not one of the demo sites this repository may test: use the target's own pages.`,
      );
  }
  const names = options.targets.map((t) => t.name);
  const used = [...code.matchAll(/targetName:\s*['"](\w+)['"]/g)].map((m) => m[1]!);
  for (const n of used)
    if (!names.includes(n))
      problems.push(`targetName '${n}' is not a demo site: use one of ${names.join(', ')}.`);
  if (options.target && !used.includes(options.target.name))
    problems.push(`Add test.use({ targetName: '${options.target.name}' }), the site this test case tests.`);

  problems.push(...assertionMapProblems(assertionMap(tc, code)));
  return problems;
}

/**
 * Puts the pre-run checks in front of another check (lint, type-check, a run): the other check runs
 * only when these find nothing, so a spec that breaks a rule never opens a browser.
 */
export function withPreRunChecks(
  file: string,
  tc: TestCase,
  options: PreRunOptions,
  next: SpecCheck,
): SpecCheck {
  return async (code, attempt) => {
    const problems = preRunProblems(file, code, tc, options);
    if (problems.length) return { ok: false, errors: `Checks before running:\n${problems.join('\n')}` };
    return next(code, attempt);
  };
}
