// The runs page: every stored run, filtered by suite, with downloads and an e-mailed export.
import type { Metadata } from 'next';
import { RunTable } from '@aiqa/dashboard';
import { Frame, PageHead, SuitePicker } from '../_components/Frame';
import { runsOfProduct } from '@aiqa/reporting-engine';
import { loadRuns, productParam, suitesOf, toRunRow } from '@/lib/data';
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
  searchParams: Promise<{ suite?: string; product?: string; emailed?: string }>;
}) {
  const params = await searchParams;
  const { suite, emailed } = params;
  // ?product= comes from the products page; without it every product's runs are listed.
  const product = productParam(params.product);
  const runs = runsOfProduct(loadRuns(), product);
  const shown = suite ? runs.filter((r) => r.run.suite === suite) : runs;
  const query =
    (suite ? `&suite=${encodeURIComponent(suite)}` : '') +
    (product ? `&product=${encodeURIComponent(product)}` : '');
  const base = product ? `/runs?product=${encodeURIComponent(product)}` : '/runs';
  const caption = [suite ? `the ${suite} suite` : '', product ? `the ${product} product` : '']
    .filter(Boolean)
    .join(' in ');
  return (
    <Frame current="/runs">
      <PageHead title="Runs" lede="Every recorded run, newest first. Open one to see its tests." />
      <SuitePicker suites={suitesOf(runs)} current={suite} base={base} />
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
        <input type="hidden" name="product" value={product ?? ''} />
        <button type="submit" className="aiqa-button--quiet">
          E-mail me this export
        </button>
      </form>
      <RunTable
        runs={shown.map(toRunRow)}
        caption={caption ? `Runs of ${caption}` : 'All runs'}
        hrefFor={(r) => `/runs/${encodeURIComponent(r.id)}`}
      />
    </Frame>
  );
}
