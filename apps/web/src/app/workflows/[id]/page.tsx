import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatDuration, formatTime, StatTile } from '@aiqa/dashboard';
import { Frame, PageHead } from '../../_components/Frame';
import { LiveUpdates } from '../../_components/LiveUpdates';
import { config } from '@/lib/config';
import { loadWorkflowRun, RUN_STATUS_LABEL, STANDING_LABEL, stepTitle } from '@/lib/workflows';

// One orchestrated run: every planned step in order with where it stands, then the evidence the
// steps wrote. The files are shown as text in <pre>, never rendered as HTML, because a story or a
// failure message can hold markup.

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Orchestrated run' };

export default async function WorkflowRun({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = loadWorkflowRun(config.data.runsDir, decodeURIComponent(id));
  if (!view) notFound();
  const { state, steps, artifacts } = view;
  const done = steps.filter((s) => s.standing === 'ok').length;
  const spent = steps.reduce((sum, s) => sum + (s.durationMs ?? 0), 0);
  return (
    <Frame current={`/workflows/${id}`}>
      <PageHead
        title={state.goal}
        lede={
          <>
            Started {formatTime(state.startedAt)} · <a href="/workflows">All orchestrated runs</a>
          </>
        }
      />
      <section aria-label="Run summary" className="aiqa-tiles">
        <StatTile label="Status" value={RUN_STATUS_LABEL[state.status]} hint={state.reason} />
        <StatTile label="Steps done" value={`${done} of ${steps.length}`} />
        <StatTile label="Time in steps" value={formatDuration(spent)} />
      </section>

      <section aria-labelledby="steps-heading">
        <h2 id="steps-heading">Steps</h2>
        {state.status === 'running' ? (
          <LiveUpdates
            src={`/workflows/${encodeURIComponent(state.id)}/events`}
            label="the steps update as each one finishes."
          />
        ) : null}
        <ol className="aiqa-tests" aria-labelledby="steps-heading">
          {steps.map((s) => (
            <li key={s.id} className="aiqa-test">
              <div className="aiqa-test__head">
                <span className="aiqa-test__title">{stepTitle(s.kind)}</span>
                <span className="aiqa-test__meta">
                  {STANDING_LABEL[s.standing]}
                  {s.durationMs !== undefined ? ` · ${formatDuration(s.durationMs)}` : ''}
                  {s.risky ? ' · needs a person’s yes' : ''}
                </span>
              </div>
              {s.summary ? (
                s.standing === 'failed' ? (
                  <pre className="aiqa-test__error">{s.summary}</pre>
                ) : (
                  <p className="aiqa-test__file">{s.summary}</p>
                )
              ) : s.why ? (
                <p className="aiqa-test__file">{s.why}</p>
              ) : null}
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="evidence-heading">
        <h2 id="evidence-heading">Evidence</h2>
        {artifacts.length ? (
          <div className="aiqa-evidence-list">
            {artifacts.map((a) => (
              <details key={a.name} className="aiqa-card">
                <summary className="aiqa-mono">{a.name}</summary>
                <pre className="aiqa-evidence">{a.text}</pre>
                {a.truncated ? (
                  <p className="aiqa-test__meta">Cut at 64 KB; the whole file is in the run folder.</p>
                ) : null}
              </details>
            ))}
          </div>
        ) : (
          <p>The steps have written no files yet.</p>
        )}
      </section>
    </Frame>
  );
}
