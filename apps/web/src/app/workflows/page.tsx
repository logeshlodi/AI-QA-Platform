import type { Metadata } from 'next';
import { EmptyState, formatTime } from '@aiqa/dashboard';
import { Frame, PageHead } from '../_components/Frame';
import { config } from '@/lib/config';
import { listWorkflowRuns, RUN_STATUS_LABEL } from '@/lib/workflows';

// The list of orchestrated runs (Phase 11, Sprint A3). It is not in the main navigation yet, so the
// page screenshots, which compare the whole navigation, stay as they are; the CLI prints its link.

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Orchestrated runs' };

export default async function Workflows() {
  const runs = listWorkflowRuns(config.data.runsDir);
  return (
    <Frame current="/workflows">
      <PageHead
        title="Orchestrated runs"
        lede="Each run takes one story from its requirement to a release note, one logged step at a time."
      />
      {runs.length ? (
        <div className="aiqa-table-wrap">
          <table className="aiqa-table">
            <caption>Orchestrated runs, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Started</th>
                <th scope="col">Goal</th>
                <th scope="col">Status</th>
                <th scope="col" className="num">
                  Steps done
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <th scope="row">
                    <a href={`/workflows/${encodeURIComponent(r.id)}`}>{formatTime(r.startedAt)}</a>
                  </th>
                  <td>{r.goal}</td>
                  <td>{RUN_STATUS_LABEL[r.status]}</td>
                  <td className="num">
                    {r.stepsDone} of {r.stepsPlanned}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No orchestrated runs yet">
          Run one, for example <code>pnpm aiqa orchestrate --story docs/examples/sort-products.feature</code>.
        </EmptyState>
      )}
    </Frame>
  );
}
