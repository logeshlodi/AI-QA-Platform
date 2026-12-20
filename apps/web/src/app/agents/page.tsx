import type { Metadata } from 'next';
import { AgentRunTable, TrendChart } from '@aiqa/dashboard';
import { Frame, PageHead } from '../_components/Frame';
import { loadAgentRuns, loadRuns } from '@/lib/data';
import { agentQualityCharts } from '@/lib/agent-quality';
import { agentTaskTrends } from '@/lib/agent-tasks';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Agent runs' };

export default async function Agents() {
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
