// Other browsers once green (Phase 12, I8): which browsers --browsers names, and the runs after
// Chromium passed, with fake runners so no browser starts.
import { describe, expect, it } from 'vitest';
import { failedBrowser, otherBrowsers, runInBrowsers, type SpecRunner } from '../src';

describe('--browsers', () => {
  it('runs no other browser by default, both with all, and the ones a list names', () => {
    expect(otherBrowsers(undefined)).toEqual([]);
    expect(otherBrowsers('chromium')).toEqual([]);
    expect(otherBrowsers('all')).toEqual(['firefox', 'webkit']);
    expect(otherBrowsers('WebKit')).toEqual(['webkit']);
    expect(otherBrowsers('chromium, webkit,firefox')).toEqual(['firefox', 'webkit']);
  });

  it('refuses a browser the framework has no project for', () => {
    expect(() => otherBrowsers('firefox,edge')).toThrow(/not edge/);
  });
});

describe('runInBrowsers', () => {
  it('runs the same code once in each browser, in order, and keeps each result', async () => {
    const seen: string[] = [];
    const runnerFor =
      (browser: string): SpecRunner =>
      async (code, attempt) => {
        seen.push(`${browser}:${attempt}:${code}`);
        return browser === 'webkit'
          ? { status: 'failed', error: 'Timed out', evidence: { trace: 'runs/webkit/trace.zip' } }
          : { status: 'passed', evidence: {}, durationMs: 1200 };
      };
    const runs = await runInBrowsers('the spec', ['firefox', 'webkit'], runnerFor);
    expect(seen).toEqual(['firefox:1:the spec', 'webkit:1:the spec']);
    expect(runs).toEqual([
      { browser: 'firefox', status: 'passed', evidence: {}, durationMs: 1200 },
      {
        browser: 'webkit',
        status: 'failed',
        error: 'Timed out',
        evidence: { trace: 'runs/webkit/trace.zip' },
      },
    ]);
    expect(failedBrowser(runs)?.browser).toBe('webkit');
    expect(failedBrowser(runs.slice(0, 1))).toBeUndefined();
    expect(failedBrowser(undefined)).toBeUndefined();
  });

  it('counts a runner that throws (a browser not installed) as a failed run', async () => {
    const runs = await runInBrowsers(
      'x',
      ['webkit'],
      () => () => Promise.reject(new Error('webkit is not installed')),
    );
    expect(runs).toEqual([
      { browser: 'webkit', status: 'failed', error: 'webkit is not installed', evidence: {} },
    ]);
  });
});
