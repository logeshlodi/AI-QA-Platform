// The release readiness page: every gate's latest result, and the release agent's go or no-go from
// them.
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { EmptyState } from '@aiqa/dashboard';
import { readReleaseSources, releaseCheck, type GateStatus, type ReleaseGate } from '@aiqa/ai-agents';
import { Frame, PageHead } from '../_components/Frame';
import { config } from '@/lib/config';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Release readiness' };

// The dashboard's badge classes, so a gate's result reads like a test's: a shape and a word as well
// as a colour, never colour alone.
const BADGE: Record<GateStatus, { className: string; label: string; icon: ReactNode }> = {
  pass: { className: 'passed', label: 'Pass', icon: <path d="M4.5 9.2l2.8 2.8 6-6.4" /> },
  fail: { className: 'failed', label: 'Fail', icon: <path d="M5.5 5.5l7 7M12.5 5.5l-7 7" /> },
  open: { className: 'flaky', label: 'Open', icon: <path d="M9 4.5v5.5M9 13v.5" /> },
  'not measured': { className: 'skipped', label: 'Not measured', icon: <path d="M5 9h8" /> },
};

function GateBadge({ status }: { status: GateStatus }) {
  const b = BADGE[status];
  return (
    <span className={`aiqa-badge aiqa-badge--${b.className}`}>
      <svg className="aiqa-badge__icon" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
        <circle cx="9" cy="9" r="9" />
        <g>{b.icon}</g>
      </svg>
      {b.label}
    </span>
  );
}

function Evidence({ gate }: { gate: ReleaseGate }) {
  const e = gate.evidence;
  if (!e) return <>None yet</>;
  return (
    <>
      {e.page ? <a href={e.page}>{e.label}</a> : e.label}
      {e.file ? (
        <>
          {' '}
          <span className="aiqa-mono">{e.file}</span>
        </>
      ) : null}
    </>
  );
}

/**
 * Release readiness: every gate's latest result and the release agent's go or no-go note, by its
 * rules alone (no model), as `pnpm aiqa release check` prints it. Each gate links to its evidence.
 */
export default async function Release() {
  const check = releaseCheck(
    readReleaseSources({
      root: config.root,
      historyDir: config.data.historyDir,
      uxScorecard: config.data.uxScorecard,
      k6Summary: config.data.k6Summary,
      mutationReport: config.data.mutationReport,
    }),
    { release: process.env.AIQA_RELEASE?.trim() || 'this build' },
  );
  const note = check.note;
  return (
    <Frame current="/release">
      <PageHead
        title="Release readiness"
        lede="Every gate's latest result, and the release agent's go or no-go from them by its rules alone. A pipeline runs the same check with pnpm aiqa release check. Shipping stays a person's decision."
      />
      {note ? (
        <section aria-labelledby="decision-heading" className="aiqa-card">
          <h2 id="decision-heading">{note.decision === 'go' ? 'Go' : 'No-go'}</h2>
          <p>{note.headline}</p>
        </section>
      ) : (
        <EmptyState title="No suite has a run in the history yet">
          <p>Run a suite with AIQA_HISTORY set, and its result shows here.</p>
        </EmptyState>
      )}
      <div className="aiqa-table-wrap">
        <table className="aiqa-table">
          <caption>Gates, as of now</caption>
          <thead>
            <tr>
              <th scope="col">Gate</th>
              <th scope="col">Result</th>
              <th scope="col">Detail</th>
              <th scope="col">Owner</th>
              <th scope="col">Evidence</th>
            </tr>
          </thead>
          <tbody>
            {check.gates.map((g) => (
              <tr key={g.id}>
                <th scope="row">{g.name}</th>
                <td>
                  <GateBadge status={g.status} />
                </td>
                <td>{g.detail ?? ''}</td>
                <td>{g.owner ?? ''}</td>
                <td>
                  <Evidence gate={g} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Frame>
  );
}
