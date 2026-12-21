// pnpm samples: writes docs/samples/, one example of what the platform produces, for a reader who
// has not run anything yet. Every sample comes from the web app's fixed fixture set
// (apps/web/tests/fixtures/seed.ts: recorded runs, heals and an orchestrated run against SauceDemo)
// or from a rules-only command, so the same commit always writes the same files and nothing here
// needs a browser, a model or the laptop's own history. pnpm samples:check then makes sure nothing
// private got in (scripts/check-samples.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { classifyByRules } from '@aiqa/ai-engine';
import { computeKpis, createRunRepository, detectFlaky, summarize } from '@aiqa/reporting-engine';
import { shop } from '@aiqa/test-data-engine';
import { createHealRepository } from '../../packages/self-healing-engine/src/store/factory';
import { HEAL_DIR, HISTORY_DIR, RUNS_DIR, seed } from '../../apps/web/tests/fixtures/seed';

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', 'samples');
// The fixture set's runs are dated 19 to 22 Nov 2026; the KPIs are read as on the day after.
const AS_OF = new Date('2026-11-23T00:00:00Z');
// The orchestrated run that went all the way to a release note.
const STORY_RUN = 'story-sort-products-20261121100000';

const write = (rel: string, text: string) => {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`);
};
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const minutes = (ms: number) => `${(ms / 60000).toFixed(1)} min`;
const firstLine = (text = '') => text.split('\n')[0]!.slice(0, 160);

/** The run history as a table, newest first: what `aiqa history` shows. */
function runHistory(): string {
  const repo = createRunRepository(HISTORY_DIR);
  const runs = repo.listRuns();
  repo.close();
  const rows = runs
    .map(summarize)
    .reverse()
    .map(
      (s) =>
        `| ${s.startedAt.slice(0, 16).replace('T', ' ')} | ${s.suite} | ${s.total} | ${s.passed} | ${s.failed} | ${s.flaky} | ${s.passRate}% | ${minutes(s.durationMs)} |`,
    );
  return [
    '# Run history',
    '',
    'Every run the history reporter recorded, newest first, as `pnpm aiqa history` lists them. Times are UTC.',
    '',
    '| Started | Suite | Tests | Passed | Failed | Flaky | Pass rate | Duration |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

/** Tests that flipped or passed only on a retry, most suspect first: what `aiqa flaky` shows. */
function flakyTests(): unknown {
  const repo = createRunRepository(HISTORY_DIR);
  const flaky = detectFlaky(repo.listRuns());
  repo.close();
  return flaky;
}

/** Every failed attempt in the history, classified by the triage rules (no model). */
function failureAnalysis(): unknown {
  const repo = createRunRepository(HISTORY_DIR);
  const runs = repo.listRuns();
  repo.close();
  return runs.flatMap(({ run, results }) => {
    // One entry per test that failed at least once in the run, whatever its retries did after.
    const tests = [...new Set(results.map((r) => r.testId))];
    return tests.flatMap((testId) => {
      const attempts = results.filter((r) => r.testId === testId).sort((a, b) => a.retry - b.retry);
      const failed = attempts.find((r) => r.status === 'failed' || r.status === 'timedOut');
      if (!failed) return [];
      const passedOnRetry = attempts.at(-1)!.status === 'passed';
      const error = firstLine(failed.errorMessage);
      return [
        {
          run: run.id,
          test: failed.title,
          file: failed.file,
          error,
          passedOnRetry,
          verdict: classifyByRules({ errorMessage: error, passedOnRetry }) ?? {
            category: 'unknown',
            reason: 'No rule matched; with a model configured, the triage agent would be asked.',
            source: 'rules',
          },
        },
      ];
    });
  });
}

/** Every healing decision in the heal audit: healed, suggested or refused, with its score. */
function healDecisions(): unknown {
  const repo = createHealRepository(HEAL_DIR);
  const events = repo.listEvents();
  repo.close();
  return events;
}

/** The dashboard's KPI figures for the fixture history (the web app's /kpis page). */
function kpis(): unknown {
  const repo = createRunRepository(HISTORY_DIR);
  const figures = computeKpis(repo.listRuns(), { now: AS_OF });
  repo.close();
  return figures;
}

/** The read-back `aiqa automate` gives before anything is generated from a manual test case. */
function automateReadBack(): string {
  const out = execFileSync(
    process.execPath,
    ['--import', 'tsx', 'packages/cli/src/bin.ts', 'automate', 'docs/examples/testcases/add-to-cart.md'],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, AI_ENABLED: 'false' } },
  );
  // The last line says where the request was kept on this machine; it means nothing to a reader.
  return out
    .split('\n')
    .filter((l) => !l.startsWith('Kept in '))
    .join('\n')
    .trim();
}

export function makeSamples(): string[] {
  seed();
  fs.rmSync(OUT, { recursive: true, force: true });
  const readme = fs.readFileSync(path.join(__dirname, 'README.template.md'), 'utf8');
  write('README.md', readme);
  write('run-history.md', runHistory());
  write('flaky-tests.json', json(flakyTests()));
  write('failure-analysis.json', json(failureAnalysis()));
  write('heal-decisions.json', json(healDecisions()));
  write('kpis.json', json(kpis()));
  // A small shop with a fixed seed: replay any data-driven failure with AIQA_SEED=42.
  write('test-data.json', json(shop({ seed: 42, customers: 2, products: 3, ordersPerCustomer: 1 })));
  write('automate-read-back.md', automateReadBack());
  const story = path.join(RUNS_DIR, STORY_RUN);
  for (const name of ['requirement.md', 'plan.md', 'report.md', 'release-note.md', 'steps.jsonl'])
    write(path.join('orchestrated-run', name), fs.readFileSync(path.join(story, name), 'utf8'));
  for (const bug of fs.readdirSync(path.join(story, 'bugs')))
    write(path.join('orchestrated-run', 'bugs', bug), fs.readFileSync(path.join(story, 'bugs', bug), 'utf8'));
  // Formatted as prettier --check expects, so CI's format check and the samples' own up-to-date
  // check agree.
  execFileSync(
    process.execPath,
    [require.resolve('prettier/bin/prettier.cjs'), '--write', '--log-level', 'warn', OUT],
    {
      cwd: ROOT,
    },
  );
  return fs.readdirSync(OUT, { recursive: true }).map(String);
}

if (require.main === module) {
  const files = makeSamples();
  console.log(`Wrote ${files.length} entries to docs/samples/.`);
}
