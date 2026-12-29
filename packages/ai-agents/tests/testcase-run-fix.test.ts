// Run and fix for a spec generated from a test case (Phase 11, Sprint A4): a pass ends the loop, a
// script problem is corrected up to the try limit, a product failure becomes a bug report without
// touching the spec, and a broken site stops it. The runner and fixer are fakes; Triage is rules only.
import { describe, expect, it } from 'vitest';
import { formatRunFix, repairUnclearText, runAndFix, runErrors, type SpecRunResult } from '../src';

const SPEC = "import { expect, test } from '../../src/fixtures';\n// first version\n";
const LOCATOR_ERROR =
  "locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'Add' })";
const ASSERTION_ERROR = 'Error: expect(locator).toHaveText(expected) failed\n\nExpected: "1"\nReceived: "2"';

const failed = (error: string, trace = 'run/trace.zip'): SpecRunResult => ({
  status: 'failed',
  error,
  evidence: { trace, video: 'run/video.webm' },
});
const passed: SpecRunResult = { status: 'passed', evidence: { trace: 'run/trace.zip' } };

/** A runner that answers from a list, one result per run, and records the code it was given. */
function runner(results: SpecRunResult[]) {
  const seen: string[] = [];
  return {
    seen,
    run: async (code: string) => {
      seen.push(code);
      return results[seen.length - 1] ?? passed;
    },
  };
}

const base = { file: 'tests/generated/automate/sd-101.spec.ts', title: 'SD-101 add a backpack' };

describe('runAndFix', () => {
  it('stops at the first pass without asking the fixer', async () => {
    const r = runner([passed]);
    let asked = 0;
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix: async () => (asked++, undefined) });
    expect(result.status).toBe('passed');
    expect(result.tries).toHaveLength(1);
    expect(asked).toBe(0);
  });

  it('corrects a locator problem and runs the corrected spec', async () => {
    const r = runner([failed(LOCATOR_ERROR), passed]);
    const errors: string[] = [];
    const result = await runAndFix(SPEC, {
      ...base,
      run: r.run,
      fix: async (code, why) => {
        errors.push(why);
        return code.replace('first', 'second');
      },
    });
    expect(result.status).toBe('passed');
    expect(result.tries.map((t) => t.action)).toEqual(['fix', 'done']);
    expect(result.tries[0]!.label).toBe('test');
    expect(r.seen[1]).toContain('second version');
    expect(result.code).toContain('second version');
    expect(errors[0]).toContain('waiting for getByRole');
  });

  it('stops after three tries and says why', async () => {
    const r = runner([failed(LOCATOR_ERROR), failed(LOCATOR_ERROR), failed(LOCATOR_ERROR), passed]);
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix: async (code) => `${code}// again\n` });
    expect(result.status).toBe('stopped');
    expect(r.seen).toHaveLength(3);
    expect(result.tries.map((t) => t.action)).toEqual(['fix', 'fix', 'stop']);
    expect(result.reason).toMatch(/^Still failing after 3 tries: locator\.click: Timeout/);
  });

  it('gives a new spec one correction before it calls a failure a product bug', async () => {
    const r = runner([failed(ASSERTION_ERROR), passed]);
    const fix = async (code: string) => code.replace('first', 'second');
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix });
    expect(result.status).toBe('passed');
    expect(result.tries.map((t) => [t.label, t.action])).toEqual([
      ['product', 'fix'],
      [undefined, 'done'],
    ]);
  });

  it('turns a product failure that stays into the bug agent input, and corrects it only once', async () => {
    const r = runner([failed(ASSERTION_ERROR), failed(ASSERTION_ERROR), passed]);
    let asked = 0;
    const fix = async (code: string) => (asked++, code.replace('first', 'second'));
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix });
    expect(result.status).toBe('bug');
    expect(asked).toBe(1);
    expect(r.seen).toHaveLength(2);
    expect(result.bug?.verdict.next).toBe('bug');
    expect(result.bug?.failure.test.title).toBe(base.title);
    expect(result.bug?.failure.evidence.trace).toBe('run/trace.zip');
  });

  it('reports the bug at once when there is no correction, as with AI off', async () => {
    const r = runner([failed(ASSERTION_ERROR)]);
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix: async () => undefined });
    expect(result.status).toBe('bug');
    expect(result.code).toBe(SPEC);
  });

  it('stops without a change when the site is down', async () => {
    const r = runner([failed('page.goto: net::ERR_CONNECTION_REFUSED at https://www.saucedemo.com/')]);
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix: async () => 'changed' });
    expect(result.status).toBe('stopped');
    expect(result.verdict?.label).toBe('environment');
    expect(result.tries.map((t) => t.action)).toEqual(['stop']);
    expect(result.code).toBe(SPEC);
  });

  it('stops without triage or a fix when a setup step kept the spec from running', async () => {
    const r = runner([
      { ...failed('The spec did not run. health: Executable does not exist'), blocked: true },
    ]);
    let asked = 0;
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix: async () => (asked++, 'changed') });
    expect(result.status).toBe('stopped');
    expect(asked).toBe(0);
    expect(result.verdict).toBeUndefined();
    expect(result.reason).toMatch(/^The spec never ran because the site or a setup step was not working/);
  });

  it('stops when the fixer has nothing, as with AI off', async () => {
    const r = runner([failed(LOCATOR_ERROR)]);
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix: async () => undefined });
    expect(result.status).toBe('stopped');
    expect(result.reason).toMatch(/could not be corrected/);
  });

  it('honours a smaller try limit', async () => {
    const r = runner([failed(LOCATOR_ERROR)]);
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix: async () => 'x', maxTries: 1 });
    expect(r.seen).toHaveLength(1);
    expect(result.tries.map((t) => t.action)).toEqual(['stop']);
  });
});

describe('a text that two elements have', () => {
  const error = [
    "Error: locator.click: Error: strict mode violation: getByText('Completed') resolved to 2 elements:",
    "    1) <a>Completed</a> aka getByRole('link', { name: 'Completed' })",
    "    2) <button>Clear completed</button> aka getByRole('button', { name: 'Clear completed' })",
  ].join('\n');
  const code = "await page.getByText('Completed').click();";

  it('becomes the locator Playwright names, without asking the fixer', async () => {
    const r = runner([failed(error), passed]);
    let asked = 0;
    const result = await runAndFix(code, { ...base, run: r.run, fix: async () => (asked++, undefined) });
    expect(result.status).toBe('passed');
    expect(asked).toBe(0);
    expect(result.code).toBe("await page.getByRole('link', { name: 'Completed' }).click();");
  });

  it('stays when no one element has exactly that name', () => {
    expect(
      repairUnclearText(code, error.replace("'link', { name: 'Completed' }", "'link', { name: 'Done' }")),
    ).toBeUndefined();
    expect(repairUnclearText(code, LOCATOR_ERROR)).toBeUndefined();
  });
});

describe('runErrors and formatRunFix', () => {
  it('adds the page and what the trace says to the error', () => {
    const text = runErrors({
      ...failed(LOCATOR_ERROR),
      page: '- textbox "Edit": Buy milk',
      trace: {
        actions: 3,
        failedAction: { name: 'click', target: "getByRole('button')", error: 'Timeout' },
        lastActions: ['goto', 'fill'],
        consoleErrors: [],
        failedRequests: [],
      },
    });
    expect(text).toContain('The page when it failed:\n- textbox "Edit": Buy milk');
    expect(text).toContain('Trace:');
    expect(text).toContain("failed at: click getByRole('button'): Timeout");
  });

  it('shows one row per try with its evidence, and escapes pipes', async () => {
    const r = runner([failed('a | b waiting for locator'), passed]);
    const result = await runAndFix(SPEC, { ...base, run: r.run, fix: async (code) => code });
    const md = formatRunFix(result);
    expect(md).toContain('Result: passed.');
    expect(md).toContain('| 1 | failed | a \\| b waiting for locator | test | corrected and run again |');
    expect(md).toContain('run/trace.zip, run/video.webm');
  });
});
