import { describe, expect, it } from 'vitest';
import type { StoredRun } from '@aiqa/reporting-engine';
import { formatFlaky, formatHistory, renderPage } from '../src';

// Snapshot tests for text people read: the CLI's tables and the files `aiqa new-page` writes. Each
// output is compared with the copy in __snapshots__, so a changed column, wording or generated line
// shows up as a diff in review. After a deliberate change: pnpm vitest run packages/cli -u, then
// read the diff before committing it.

const runOf = (suite: string, at: string, statuses: ('passed' | 'failed')[][]): StoredRun => ({
  run: { id: `${suite}-${at}`, suite, startedAt: at, finishedAt: at, environment: 'local' },
  results: statuses.flatMap((attempts, i) =>
    attempts.map((status, retry) => ({
      runId: `${suite}-${at}`,
      testId: `t${i}`,
      retry,
      title: `test ${i}`,
      file: 'tests/x.spec.ts',
      project: 'chromium',
      status,
      durationMs: 10,
    })),
  ),
});

const runs = [
  runOf('api', '2026-11-19T10:00:00.000Z', [['passed'], ['passed']]),
  runOf('ui', '2026-11-19T11:00:00.000Z', [['passed'], ['failed', 'passed'], ['failed', 'failed']]),
  runOf('ui', '2026-11-20T09:30:00.000Z', [['passed'], ['passed'], ['failed', 'passed']]),
  runOf('ui', '2026-11-21T09:30:00.000Z', [['passed'], ['failed', 'passed'], ['passed']]),
];

describe('CLI output snapshots', () => {
  it('aiqa history: the run table', () => {
    expect(formatHistory(runs)).toMatchSnapshot();
  });

  it('aiqa flaky: the flaky-test list', () => {
    expect(formatFlaky(runs)).toMatchSnapshot();
  });

  it('aiqa new-page: the page object and starter spec it writes', () => {
    const files = renderPage({
      name: 'Inventory',
      site: 'saucedemo',
      urlPath: '/inventory.html',
      target: 'saucedemo',
      ariaSnapshot: `
- heading "Products" [level=2]
- combobox "Sort by"
- button "Add to cart"
- link "Shopping cart"
`,
    });
    for (const file of files) expect(file.content).toMatchSnapshot(file.path.replaceAll('\\', '/'));
  });
});
