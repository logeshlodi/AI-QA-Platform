import type { Metadata } from 'next';
import { RunTable } from '@aiqa/dashboard';
import { Frame, PageHead, SuitePicker } from '../_components/Frame';
import { loadRuns, suitesOf, toRunRow } from '@/lib/data';
import { emailExport } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Runs' };

const EMAILED: Record<string, string> = {
  sent: 'Sent. The export is on its way to your e-mail address, as CSV and Excel.',
  failed: 'Not sent: the mail server did not take the message. Try again later.',
  'no-address': 'Not sent: your account has no e-mail address.',
};

export default async function Runs({
  searchParams,
}: {
  searchParams: Promise<{ suite?: string; emailed?: string }>;
}) {
  const { suite, emailed } = await searchParams;
  const runs = loadRuns();
  const shown = suite ? runs.filter((r) => r.run.suite === suite) : runs;
  const query = suite ? `&suite=${encodeURIComponent(suite)}` : '';
  return (
    <Frame current="/runs">
      <PageHead title="Runs" lede="Every recorded run, newest first. Open one to see its tests." />
      <SuitePicker suites={suitesOf(runs)} current={suite} base="/runs" />
      {emailed && EMAILED[emailed] ? (
        <p role="status" className="aiqa-card">
          {EMAILED[emailed]}
        </p>
      ) : null}
      <form action={emailExport} className="aiqa-form" aria-label="Export these runs">
        <a href={`/runs/export?format=csv${query}`} download>
          Download CSV
        </a>{' '}
        <a href={`/runs/export?format=xlsx${query}`} download>
          Download Excel
        </a>{' '}
        <input type="hidden" name="suite" value={suite ?? ''} />
        <button type="submit" className="aiqa-button--quiet">
          E-mail me this export
        </button>
      </form>
      <RunTable
        runs={shown.map(toRunRow)}
        caption={suite ? `Runs of the ${suite} suite` : 'All runs'}
        hrefFor={(r) => `/runs/${encodeURIComponent(r.id)}`}
      />
    </Frame>
  );
}
