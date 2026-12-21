import { describe, expect, it } from 'vitest';
import { triageByRules, type TriageContext } from '../src';

// The rules' decision boundaries, one at a time. Mutation testing (pnpm test:mutation) showed the
// labelled cases in triage.test.ts reach each rule but not its edges: a `>=` read as `>`, or an
// `&&` as `||`, still passed. Each test here pins one edge, on both sides.

const ctx = (over: Partial<TriageContext> = {}, run: Partial<TriageContext['run']> = {}): TriageContext => ({
  testId: 't1',
  title: 'checkout › completes an order',
  file: 'checkout.spec.ts',
  project: 'chromium',
  errorMessage: 'Error: something unclassified happened',
  attempts: ['failed'],
  previous: [],
  otherFailures: [],
  ...over,
  run: { id: 'r1', suite: 'ui', failing: 1, total: 50, sameError: 0, ...run },
});

const label = (c: TriageContext) => triageByRules(c)?.label;

describe('triage rules: retry', () => {
  it('calls a fail-then-pass flaky, and names the attempts', () => {
    const v = triageByRules(ctx({ attempts: ['failed', 'passed'] }));
    expect(v).toMatchObject({ label: 'flaky', evidence: ['attempts: failed → passed'] });
    expect(v?.reason).toMatch(/passed on a retry/);
  });

  it('does not call a single attempt, or retries that never passed, flaky by retry', () => {
    expect(label(ctx({ attempts: ['passed'] }))).toBeUndefined();
    expect(label(ctx({ attempts: ['failed', 'failed'] }))).toBeUndefined();
    expect(label(ctx({ attempts: ['passed', 'failed'] }))).toBeUndefined();
  });
});

describe('triage rules: the environment', () => {
  it('reads a network error as the environment, with the first line as evidence', () => {
    const v = triageByRules(ctx({ errorMessage: 'page.goto: net::ERR_CONNECTION_REFUSED\n  at x.ts:1' }));
    expect(v).toMatchObject({
      label: 'environment',
      evidence: ['error: page.goto: net::ERR_CONNECTION_REFUSED'],
    });
    expect(v?.reason).toMatch(/network or server-availability/);
  });

  it('reads a device that stopped answering as the environment, not the app', () => {
    for (const error of [
      "device 'emulator-5554' not found",
      'Error: instrumentation process is not running (probably crashed)',
      'A session is either terminated or not started',
    ]) {
      const v = triageByRules(ctx({ errorMessage: error }));
      expect(v?.label, error).toBe('environment');
      expect(v?.reason).toMatch(/device or Appium/);
      expect(v?.evidence).toEqual([`error: ${error}`]);
    }
  });

  it('reads 3 others failing the same way, with at least a fifth of the run failing, as the environment', () => {
    const v = triageByRules(ctx({}, { sameError: 3, failing: 10, total: 50 }));
    expect(v).toMatchObject({
      label: 'environment',
      reason: '3 other tests failed with the same error in this run.',
      evidence: ['10 of 50 tests failed', 'same error: 4 tests'],
    });
  });

  it('needs both: 2 alike is not enough, nor 3 alike in a run where under a fifth failed', () => {
    expect(label(ctx({}, { sameError: 2, failing: 10, total: 50 }))).toBeUndefined();
    expect(label(ctx({}, { sameError: 3, failing: 9, total: 50 }))).toBeUndefined();
    expect(label(ctx({}, { sameError: 3, failing: 10, total: 0 }))).toBe('environment'); // no total: counts as 1
  });
});

describe('triage rules: history', () => {
  const past = (...outcomes: ('passed' | 'failed' | 'flaky')[]) => outcomes.map((outcome) => ({ outcome }));

  it('calls a result that flips three times flaky, and lists the history', () => {
    // passed, failed, passed, then this failure: green-red, red-green, green-red = 3 flips.
    const v = triageByRules(ctx({ previous: past('passed', 'failed', 'passed') }));
    expect(v).toMatchObject({ label: 'flaky', evidence: ['history: passed, failed, passed, failed'] });
    expect(v?.reason).toBe('Its result keeps changing between runs (3 green/red changes) without a pattern.');
  });

  it('does not call two flips flaky, nor count the first run as a flip', () => {
    expect(label(ctx({ previous: past('failed', 'passed') }))).toBeUndefined(); // 2 flips
    expect(label(ctx({ previous: past('passed', 'passed', 'passed') }))).toBeUndefined(); // 1 flip
  });

  it('counts a flaky run as green', () => {
    expect(label(ctx({ previous: past('flaky', 'failed', 'flaky') }))).toBe('flaky');
  });
});

describe('triage rules: the test and the product', () => {
  it('reads a web or a mobile locator that found nothing as the test', () => {
    for (const error of [
      "locator.click: Timeout 5000ms exceeded.\nwaiting for getByRole('button', { name: 'Pay' })",
      "element ('~login') still not displayed after 10000ms",
    ]) {
      const v = triageByRules(ctx({ errorMessage: error }));
      expect(v?.label, error).toBe('test');
      expect(v?.reason).toMatch(/locator did not resolve/);
      expect(v?.evidence).toEqual([`error: ${error.split('\n')[0]}`]);
    }
  });

  it('reads a failed assertion as the product, when nothing else explains it', () => {
    const error = 'expect(locator).toHaveText(expected)\nExpected: "6"\nReceived: "5"';
    const v = triageByRules(ctx({ errorMessage: error }));
    expect(v).toMatchObject({ label: 'product', evidence: ['error: expect(locator).toHaveText(expected)'] });
    expect(v?.reason).toMatch(/assertion on what the application did/);
  });

  // Playwright's call log for a failed toHaveText always has "waiting for locator(...)", found or not.
  const textCheck = (found: string) =>
    'Error: expect(locator).toHaveText(expected) failed\n\nLocator: getByTestId(\'badge\')\nExpected: "2"\n' +
    found +
    '\nCall log:\n  - Expect "toHaveText" with timeout 5000ms\n  - waiting for getByTestId(\'badge\')';

  it('reads a wrong text on an element that was found as the product, despite the call log', () => {
    const v = triageByRules(
      ctx({ errorMessage: textCheck('Received: "1"\n    - locator resolved to <span>1</span>') }),
    );
    expect(v).toMatchObject({
      label: 'product',
      evidence: ['error: Error: expect(locator).toHaveText(expected) failed'],
    });
  });

  it('still reads an assertion whose locator found nothing, or found too many, as the test', () => {
    expect(label(ctx({ errorMessage: textCheck('Error: element(s) not found') }))).toBe('test');
    expect(label(ctx({ errorMessage: textCheck('Received: <element(s) not found>') }))).toBe('test');
    expect(
      label(
        ctx({
          errorMessage: textCheck(
            "Error: strict mode violation: getByTestId('badge') resolved to 2 elements",
          ),
        }),
      ),
    ).toBe('test');
  });

  it('checks the environment before the product: an assertion during an outage is the outage', () => {
    const error = 'Expected: 200\nReceived: 503 Service Unavailable';
    expect(label(ctx({ errorMessage: error }))).toBe('environment');
  });

  it('leaves an error no rule recognises to the model', () => {
    expect(triageByRules(ctx())).toBeUndefined();
  });
});
