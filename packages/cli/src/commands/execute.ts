// The runner the execution agent uses from the CLI (Phase 11, Sprint A2): it runs the given specs with
// Playwright, one command per package, and reads what happened back from the run history the
// suites' history reporter writes, so the agent sees each test after its retries.
import { spawnSync } from 'node:child_process';
import { outcomesOf, type StoredRun } from '@aiqa/reporting-engine';
import { runCommands, type ExecutedTest, type ExecutionRunner } from '@aiqa/ai-agents';

/** Every test of the runs that started at or after `since`, as the execution agent reads them. */
export function testsSince(
  runs: readonly StoredRun[],
  since: string,
): { runId: string; tests: ExecutedTest[] } {
  const fresh = runs.filter((r) => r.run.startedAt >= since);
  return {
    runId: fresh.map((r) => r.run.id).join('+') || 'no-run-recorded',
    tests: fresh.flatMap((r) =>
      outcomesOf(r.results).map((o): ExecutedTest => ({
        title: o.title,
        file: o.file,
        ...(o.project ? { project: o.project } : {}),
        status: o.outcome,
        ...(o.errorMessage ? { error: o.errorMessage } : {}),
        attempts: Math.max(1, Math.min(10, o.attempts)),
        passedOnRetry: o.outcome === 'flaky' ? 1 : 0,
      })),
    ),
  };
}

/** Runs specs through `pnpm --filter <package> exec playwright test` and reads the history back. */
export function playwrightRunner(root: string, readRuns: () => StoredRun[]): ExecutionRunner {
  return async (specs) => {
    const since = new Date().toISOString();
    for (const command of runCommands(
      root,
      specs.map((spec) => ({ spec, score: 0, reasons: [] })),
    )) {
      console.log(`\n> ${command}`);
      // runCommands builds these from the selected spec paths and the packages' own manifests.
      spawnSync(command, { cwd: root, stdio: 'inherit', shell: true }); // nosemgrep
    }
    return testsSince(readRuns(), since);
  };
}
