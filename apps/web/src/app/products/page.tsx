// The products page: every product in the run history side by side, as pnpm aiqa products prints
// it.
import type { Metadata } from 'next';
import { EmptyState } from '@aiqa/dashboard';
import { productAnalytics } from '@aiqa/reporting-engine';
import { Frame, PageHead } from '../_components/Frame';
import { loadHealEvents, loadRuns } from '@/lib/data';
import { shortLabel } from '@/lib/labels';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Products' };

/**
 * Every product in the run history side by side, as `pnpm aiqa products` prints it. A run names its
 * product with AIQA_PRODUCT; runs that name none belong to the platform's own product. Each name opens
 * the runs list for that product alone.
 */
export default async function Products() {
  const products = productAnalytics(loadRuns(500), loadHealEvents());
  return (
    <Frame current="/products">
      <PageHead
        title="Products"
        lede="Every product that records runs here, side by side. A pipeline names its product with AIQA_PRODUCT, and the same figures print with pnpm aiqa products."
      />
      {products.length === 0 ? (
        <EmptyState title="No runs recorded yet">
          <p>Run a suite with AIQA_HISTORY set, and its product shows here.</p>
        </EmptyState>
      ) : (
        <div className="aiqa-table-wrap">
          <table className="aiqa-table">
            <caption>Products in the run history</caption>
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Runs</th>
                <th scope="col">Suites</th>
                <th scope="col">Pass rate</th>
                <th scope="col">Green runs</th>
                <th scope="col">Flaky tests</th>
                <th scope="col">Heals</th>
                <th scope="col">Top failure</th>
                <th scope="col">Last run</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.product}>
                  <th scope="row">
                    <a href={`/runs?product=${encodeURIComponent(p.product)}`}>{p.product}</a>
                  </th>
                  <td>{p.runs}</td>
                  <td>{p.suites.join(', ')}</td>
                  <td>{p.passRate}%</td>
                  <td>{p.greenRuns}%</td>
                  <td>{p.flakyTests}</td>
                  <td>
                    {p.heals.healed} healed, {p.heals.refused} refused
                  </td>
                  <td>{p.failures[0] ? `${p.failures[0].category} (${p.failures[0].count})` : 'None'}</td>
                  <td>{shortLabel(p.lastRunAt)} UTC</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Frame>
  );
}
