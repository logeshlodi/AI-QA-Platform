import { describe, expect, it } from 'vitest';
import { allureSummaryMarkdown, type AllureResult } from '../src';

// The Markdown summary CI writes to its job summary page, compared with the copy in __snapshots__.
// A changed heading, column or sentence shows up as a diff in review; refresh it deliberately with
// pnpm vitest run packages/reporting-engine -u and read the diff before committing it.

const result = (
  suite: string,
  status: AllureResult['status'],
  historyId: string,
  stop: number,
): AllureResult =>
  ({
    uuid: `${historyId}-${stop}`,
    historyId,
    name: historyId,
    status,
    stop,
    labels: [{ name: 'parentSuite', value: suite }],
  }) as AllureResult;

describe('report snapshots', () => {
  it('the Allure summary for a run with failures and a retried test', () => {
    const results = [
      result('API', 'passed', 'a', 1),
      result('API', 'failed', 'b', 1),
      result('API', 'passed', 'b', 2), // retried, passed: counted once, as passed
      result('UI', 'broken', 'c', 1),
      result('UI', 'skipped', 'd', 1),
      result('Data', 'passed', 'e', 1),
    ];
    const categories = [
      { name: 'Product defects', tests: 0 },
      { name: 'Test defects', tests: 1 },
    ];
    expect(allureSummaryMarkdown(results, categories, 'the allure-report artifact')).toMatchSnapshot();
  });

  it('the Allure summary when nothing failed', () => {
    expect(allureSummaryMarkdown([result('API', 'passed', 'a', 1)], [], 'here')).toMatchSnapshot();
  });
});
