// Reading the Chromium run of a generated spec back from Playwright's JSON report (Phase 11, Sprint
// A4): the one test's result, its error, and the trace, video and screenshot kept as evidence.
import { describe, expect, it } from 'vitest';
import { pageFromErrorContext, specRunFromReport } from '../src/commands/automate-run';

const FILE = 'tests/generated/automate/sd-101.spec.ts';

const report = (specs: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ suites: [{ title: 'root', suites: [{ title: 'inner', specs }] }], ...extra });

const spec = (file: string, result: Record<string, unknown>, title = 'adds a backpack') => ({
  title,
  file,
  tests: [{ projectName: 'chromium', results: [result] }],
});

describe('specRunFromReport', () => {
  it('reads a passing test and its trace', () => {
    const run = specRunFromReport(
      report([
        spec('generated/automate/sd-101.spec.ts', {
          status: 'passed',
          duration: 1234,
          attachments: [{ name: 'trace', path: '/out/try-1/trace.zip' }],
        }),
      ]),
      FILE,
      (f) => f.replace('/out/', '.aiqa/'),
    );
    expect(run).toEqual({
      status: 'passed',
      evidence: { trace: '.aiqa/try-1/trace.zip' },
      durationMs: 1234,
    });
  });

  it('reads a failure with its error, video and screenshot', () => {
    const run = specRunFromReport(
      report([
        spec('generated/automate/sd-101.spec.ts', {
          status: 'failed',
          error: { message: 'locator.click: Timeout 10000ms exceeded.' },
          attachments: [
            { name: 'screenshot', path: 'shot.png' },
            { name: 'video', path: 'video.webm' },
            { name: 'trace', path: 'trace.zip' },
          ],
        }),
      ]),
      FILE,
    );
    expect(run.status).toBe('failed');
    expect(run.error).toBe('locator.click: Timeout 10000ms exceeded.');
    expect(run.evidence).toEqual({ trace: 'trace.zip', video: 'video.webm', screenshot: 'shot.png' });
  });

  it('reads a skip because the site is down as a run that never happened, not as a failure', () => {
    const skipped = {
      ...spec('generated/automate/sd-101.spec.ts', { status: 'skipped' }),
      tests: [
        {
          projectName: 'chromium',
          results: [{ status: 'skipped' }],
          annotations: [{ type: 'skip', description: 'target-down: restfulBooker failed its health check' }],
        },
      ],
    };
    expect(specRunFromReport(report([skipped]), FILE)).toMatchObject({
      status: 'failed',
      blocked: true,
      error: 'The spec did not run. It was skipped: target-down: restfulBooker failed its health check',
    });
  });

  it('says why the spec never ran when a setup project failed', () => {
    const run = specRunFromReport(
      report([
        spec('health.setup.ts', { status: 'failed', error: { message: 'saucedemo is down' } }, 'health'),
      ]),
      FILE,
    );
    expect(run.status).toBe('failed');
    expect(run.error).toBe('The spec did not run. health: saucedemo is down');
    expect(run.blocked).toBe(true);
  });

  it('uses the report errors when no test ran at all', () => {
    const run = specRunFromReport(
      report([], { errors: [{ message: 'SyntaxError: Unexpected token' }] }),
      FILE,
    );
    expect(run.error).toBe('The spec did not run. SyntaxError: Unexpected token');
    expect(run.blocked).toBeUndefined();
  });

  it('treats a missing or broken report as a failure', () => {
    expect(specRunFromReport('', FILE)).toEqual({
      status: 'failed',
      error: 'Playwright gave no report that could be read.',
      evidence: {},
    });
  });
});

describe('the page when a test failed', () => {
  it("is the YAML block of Playwright's error context, and nothing when there is none", () => {
    const markdown =
      '# Error details\n\n```\nError: x\n```\n\n```yaml\n- listitem: Buy milk\n```\n\n# Test source\n\n```ts\n1\n```';
    expect(pageFromErrorContext(markdown)).toBe('- listitem: Buy milk');
    expect(pageFromErrorContext('# Error details')).toBeUndefined();
  });
});
