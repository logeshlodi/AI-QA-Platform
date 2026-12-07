/**
 * @aiqa/ux: UX checks for any page, each returning findings with a stable key.
 *
 *   import { checkAtWidth, checkKeyboard, againstKnown, describe } from '@aiqa/ux';
 *   const findings = await checkAtWidth(page, 360);
 *   expect(describe(againstKnown(findings, known).new)).toBe('');
 *
 * Measuring runs in the browser (collect.ts); judging is plain functions (analyse.ts), unit-tested
 * without one. A check reports what it found; the spec decides what fails, usually anything new.
 */
export * from './analyse';
export * from './checks';
export { FOCUSABLE, TEXT_SPACING_CSS } from './collect';
export * from './report';
export * from './budgets';
