// The agent runs page: tokens used per night by each agent, what they cost on each model, and the
// quality and task trends.
import type { Metadata } from 'next';
import { AgentRunTable, TrendChart } from '@aiqa/dashboard';
import { Frame, PageHead } from '../_components/Frame';
import { loadAgentRuns, loadAgentUsage, loadRuns } from '@/lib/data';
import { agentQualityCharts } from '@/lib/agent-quality';
import { agentTaskTrends } from '@/lib/agent-tasks';
import { agentUsageView } from '@/lib/agent-usage';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Agent runs' };

export default async function Agents() {
  const usage = agentUsageView(loadAgentUsage());
  const n = (v: number) => v.toLocaleString('en-US');
  const runs = loadRuns();
  const tasks = agentTaskTrends(runs);
  const quality = agentQualityCharts(runs).filter((c) => c.points.length);
  return (
    <Frame current="/agents">
      <PageHead
        title="Agent runs"
        lede="The agent run log: which agent ran, whether the model or the rules answered, and how long it took."
      />
      {/* The charts appear once a task eval has been recorded (the nightly's `aiqa agents eval
          tasks --record`); until then the page is the run log alone. */}
      {tasks.success.length ? (
        <section aria-labelledby="agent-tasks">
          <h2 id="agent-tasks">Whole tasks: a failure to a bug report</h2>
          <div className="aiqa-grid-2">
            <TrendChart title="Tasks that ended right" unit="%" points={tasks.success} min={0} max={100} />
            <TrendChart title="Tool-call accuracy" unit="%" points={tasks.toolAccuracy} min={0} max={100} />
            <TrendChart title="Model steps per task" points={tasks.steps} min={0} />
            <TrendChart title="Minutes per task" unit=" min" points={tasks.minutes} min={0} />
          </div>
        </section>
      ) : null}
      {/* Tokens and cost appear once a model call has recorded its tokens (any run with a model). */}
      {usage.latest ? (
        <section aria-labelledby="agent-tokens">
          <h2 id="agent-tokens">Tokens and cost</h2>
          <TrendChart title="Tokens per night (in and out)" points={usage.tokens} min={0} />
          <div className="aiqa-grid-2">
            <div className="aiqa-table-wrap">
              <table className="aiqa-table">
                <caption>
                  Tokens by agent on {usage.latest.day} ({usage.latest.calls} model calls, $
                  {usage.latest.costUsd.toFixed(2)} as run)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Agent</th>
                    <th scope="col">Calls</th>
                    <th scope="col">Tokens in</th>
                    <th scope="col">Tokens out</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.latest.byAgent.map((a) => (
                    <tr key={a.agent}>
                      <th scope="row">{a.agent}</th>
                      <td>{a.calls}</td>
                      <td>{n(a.input)}</td>
                      <td>{n(a.output)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="aiqa-table-wrap">
              <table className="aiqa-table">
                <caption>
                  The same night on each hosted model (prices as of {usage.pricesAsOf}, standard rates)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.costs.map((c) => (
                    <tr key={c.model}>
                      <th scope="row">{c.model}</th>
                      <td>${c.usd.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}
      {/* Judged quality appears once a judged night is recorded (the nightly's `aiqa agents judge all
          --record`): one chart per agent, its gate drawn as a dashed line. */}
      {quality.length ? (
        <section aria-labelledby="agent-quality">
          <h2 id="agent-quality">Judged quality per agent, 1 to 5</h2>
          <div className="aiqa-grid-2">
            {quality.map((c) => (
              <TrendChart key={c.agent} title={c.agent} points={c.points} min={1} max={5} gate={c.gate} />
            ))}
          </div>
        </section>
      ) : null}
      <AgentRunTable runs={loadAgentRuns()} />
    </Frame>
  );
}
