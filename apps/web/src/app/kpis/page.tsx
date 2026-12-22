// The KPIs page: pass rate by pipeline, run time by suite, why tests fail, flaky tests and the UX
// scorecard, over thirty days.
import type { Metadata } from 'next';
import { EmptyState, formatDuration, formatTime, StatTile, TrendChart } from '@aiqa/dashboard';
import { computeKpis, readUxScorecard } from '@aiqa/reporting-engine';
import { Frame, PageHead } from '../_components/Frame';
import { NextNightly } from '../_components/NextNightly';
import { config } from '@/lib/config';
import { benchmarks, benchmarkTiles } from '@/lib/benchmarks';
import { loadAgentRuns, loadHealEvents, loadRuns } from '@/lib/data';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'KPIs' };

const WINDOW_DAYS = 30;
const CATEGORY_LABEL: Record<string, string> = {
  product: 'Product',
  test: 'Test',
  environment: 'Environment',
  flaky: 'Flaky',
  performance: 'Performance',
  infrastructure: 'Infrastructure',
  unknown: 'Not classified',
};
const signed = (n: number) => (n > 0 ? `+${n}%` : `${n}%`);

/**
 * The KPIs a team lead watches, over the last 30 days of recorded runs (counted back from the newest
 * run, so a quiet week does not empty the page): pass rate by pipeline, run time by suite, failure
 * categories over time, and flaky tests.
 */
export default async function Kpis() {
  const runs = loadRuns(1000);
  const newest = runs[0]?.run.startedAt;
  const k = computeKpis(runs, { now: newest ? new Date(newest) : new Date(), windowDays: WINDOW_DAYS });
  const failures = k.failuresByDay.reduce((n, d) => n + d.total, 0);
  const ux = readUxScorecard(config.data.uxScorecard);
  const tiles = benchmarkTiles(benchmarks(runs, loadHealEvents(), loadAgentRuns(5000)));
  return (
    <Frame current="/kpis">
      <PageHead
        title="KPIs"
        lede={
          <>
            Pass rate by pipeline, run time by suite, why tests fail, and flaky tests, over the {WINDOW_DAYS}{' '}
            days up to the newest run. Whether this build can ship: <a href="/release">release readiness</a>.
          </>
        }
      />
      {/* Its own line: two inline links on one wrapping line can be drawn over each other (ux checks). */}
      <p className="aiqa-page-lede">
        Each product that records runs here, side by side: <a href="/products">products</a>.
      </p>
      <NextNightly />
      {k.runs === 0 ? (
        <EmptyState title="No runs recorded yet" />
      ) : (
        <>
          <section aria-label="Key numbers" className="aiqa-tiles">
            <StatTile label="Runs" value={String(k.runs)} hint={`last ${WINDOW_DAYS} days`} />
            <StatTile
              label="Pipelines"
              value={String(k.pipelines.length)}
              hint={k.pipelines.map((p) => p.pipeline).join(' · ')}
            />
            <StatTile
              label="Failed tests"
              value={String(failures)}
              hint="once per test per run, after retries"
            />
            <StatTile label="Flaky tests" value={String(k.flakyTests)} hint="passed on a retry, or flipped" />
          </section>

          {/* Phase 12, I7: what the healing, triage and quarantine features have done, from what is recorded. */}
          <section aria-label="Benchmarks" className="aiqa-tiles">
            {tiles.map((t) => (
              <StatTile key={t.label} label={t.label} value={t.value} hint={t.hint} />
            ))}
          </section>

          <div className="aiqa-table-wrap">
            <table className="aiqa-table">
              <caption>Pass rate by pipeline</caption>
              <thead>
                <tr>
                  <th scope="col">Pipeline</th>
                  <th scope="col" className="num">
                    Runs
                  </th>
                  <th scope="col" className="num">
                    Green runs
                  </th>
                  <th scope="col" className="num">
                    Tests green
                  </th>
                  <th scope="col">Last run</th>
                </tr>
              </thead>
              <tbody>
                {k.pipelines.map((p) => (
                  <tr key={p.pipeline}>
                    <th scope="row">{p.pipeline === 'unknown' ? 'Not recorded' : p.pipeline}</th>
                    <td className="num">{p.runs}</td>
                    <td className="num">{p.greenRuns}%</td>
                    <td className="num">{p.testPassRate}%</td>
                    <td>{formatTime(p.lastRunAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="aiqa-table-wrap">
            <table className="aiqa-table">
              <caption>Run time by suite</caption>
              <thead>
                <tr>
                  <th scope="col">Suite</th>
                  <th scope="col" className="num">
                    Runs
                  </th>
                  <th scope="col" className="num">
                    Median
                  </th>
                  <th scope="col" className="num">
                    Last run
                  </th>
                  <th scope="col" className="num">
                    Last against median
                  </th>
                </tr>
              </thead>
              <tbody>
                {k.durations.map((d) => (
                  <tr key={d.suite}>
                    <th scope="row">{d.suite}</th>
                    <td className="num">{d.runs}</td>
                    <td className="num">{formatDuration(d.medianMs)}</td>
                    <td className="num">{formatDuration(d.lastMs)}</td>
                    <td className="num">{signed(d.lastVsMedianPct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {k.failuresByDay.some((d) => d.total > 0) ? (
            <div className="aiqa-table-wrap">
              <table className="aiqa-table">
                <caption>Failure categories by day</caption>
                <thead>
                  <tr>
                    <th scope="col">Day (UTC)</th>
                    {k.categories.map((c) => (
                      <th key={c} scope="col" className="num">
                        {CATEGORY_LABEL[c] ?? c}
                      </th>
                    ))}
                    <th scope="col" className="num">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {k.failuresByDay
                    .filter((d) => d.total > 0)
                    .map((d) => (
                      <tr key={d.day}>
                        <th scope="row">{d.day}</th>
                        {k.categories.map((c) => (
                          <td key={c} className="num">
                            {d.counts[c] ?? 0}
                          </td>
                        ))}
                        <td className="num">{d.total}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No failures in this window" />
          )}

          <TrendChart
            title="Flaky outcomes per day"
            unit=""
            points={k.flakyByDay.map((d) => ({ label: d.day.slice(5), value: d.count }))}
            min={0}
          />
        </>
      )}

      <section aria-labelledby="ux-heading">
        <h2 id="ux-heading">UX scorecard</h2>
        {ux ? (
          <>
            <p className="aiqa-page-lede">
              {ux.score}% of the UX checks passed outright in the latest report ({formatTime(ux.generatedAt)}
              ). Known findings are reviewed and accepted for now; failed ones are new.
            </p>
            {ux.surfaces.map((s) => (
              <div className="aiqa-table-wrap" key={s.surface}>
                <table className="aiqa-table">
                  <caption>
                    {s.surface}: {s.score}% of UX checks passed
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Area</th>
                      <th scope="col" className="num">
                        Checks
                      </th>
                      <th scope="col" className="num">
                        Passed
                      </th>
                      <th scope="col" className="num">
                        Known
                      </th>
                      <th scope="col" className="num">
                        Failed
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.areas.map((a) => (
                      <tr key={a.area}>
                        <th scope="row">{a.area}</th>
                        <td className="num">{a.checks}</td>
                        <td className="num">{a.passed}</td>
                        <td className="num">{a.known}</td>
                        <td className="num">{a.failed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </>
        ) : (
          <EmptyState title="No UX scorecard yet: run the ux projects, then pnpm report:allure" />
        )}
      </section>
    </Frame>
  );
}
