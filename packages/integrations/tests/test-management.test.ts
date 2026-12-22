// Unit tests for turning a Playwright report into results for a test management tool.
import { describe, expect, it } from 'vitest';
import { checkedTestManagement, resultsFromPlaywright, type TestManagementAdapter } from '../src';

const report = {
  suites: [
    {
      title: 'cart.spec.ts',
      specs: [
        {
          title: 'C1 SHOP-30 SHOP-T1 adds an item to the cart',
          tags: [],
          tests: [
            { projectName: 'chromium', status: 'expected', results: [{ status: 'passed', duration: 1200 }] },
            {
              projectName: 'firefox',
              status: 'unexpected',
              results: [{ status: 'failed', duration: 900, error: { message: 'expected 1\nreceived 0' } }],
            },
          ],
        },
      ],
      suites: [
        {
          title: 'removing',
          specs: [
            {
              title: 'removes the last item',
              tags: ['@C2'],
              tests: [
                {
                  status: 'flaky',
                  annotations: [{ type: 'xray', description: 'SHOP-31' }],
                  results: [
                    { status: 'failed', duration: 500 },
                    { status: 'passed', duration: 400 },
                  ],
                },
              ],
            },
            {
              title: 'checks out',
              tags: [],
              tests: [{ annotations: [{ type: 'case', description: 'C3' }], status: 'skipped', results: [] }],
            },
            {
              title: 'names no case',
              tags: [],
              tests: [{ status: 'expected', results: [{ status: 'passed' }] }],
            },
          ],
        },
      ],
    },
  ],
};

describe('resultsFromPlaywright', () => {
  it('gives each TestRail case the worst result of the tests that name it', () => {
    const results = resultsFromPlaywright(report, 'testrail');
    expect(results.map((r) => [r.caseId, r.status, r.durationMs])).toEqual([
      ['C1', 'failed', 2100],
      ['C2', 'passed', 900],
      ['C3', 'skipped', 0],
    ]);
    expect(results[0]?.comment).toContain('(firefox): failed');
    expect(results[0]?.comment).toContain('expected 1');
  });

  it('reads Xray keys from titles and annotations, and Zephyr keys apart from them', () => {
    expect(resultsFromPlaywright(report, 'xray').map((r) => r.caseId)).toEqual(['SHOP-30', 'SHOP-31']);
    expect(resultsFromPlaywright(report, 'zephyr').map((r) => r.caseId)).toEqual(['SHOP-T1']);
  });

  it('refuses something that is not a Playwright JSON report', () => {
    expect(() => resultsFromPlaywright({ stats: {} }, 'testrail')).toThrow();
  });
});

describe('checkedTestManagement', () => {
  const adapter: TestManagementAdapter = {
    name: 'fake',
    readTestCase: () => Promise.resolve({ id: 'C1', title: '', preconditions: [], steps: [] }),
    publishResults: () => Promise.resolve({ sent: true, status: 200, data: { count: -1, target: 'R1' } }),
  };

  it('checks what an adapter answers', async () => {
    const checked = checkedTestManagement(adapter);
    await expect(checked.readTestCase('C1')).rejects.toThrow();
    await expect(
      checked.publishResults({ name: 'run', results: [{ caseId: 'C1', status: 'passed' }] }),
    ).rejects.toThrow();
  });

  it('checks the run before it reaches the adapter', async () => {
    await expect(
      checkedTestManagement(adapter).publishResults({ name: 'run', results: [] }),
    ).rejects.toThrow();
  });
});
