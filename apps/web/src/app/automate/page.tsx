// The automate page: paste a manual test case and follow it as it becomes a reviewed Playwright
// spec.
import type { Metadata } from 'next';
import { formatTime } from '@aiqa/dashboard';
import { Frame, PageHead } from '../_components/Frame';
import { LiveUpdates } from '../_components/LiveUpdates';
import { automateProgress, STAGE_LABEL } from '@/lib/automate-progress';
import { config } from '@/lib/config';
import { AutomatePanel } from './AutomatePanel';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Automate a test case' };

// Not in the navigation yet: the page screenshots compare the whole menu, so adding a link means
// reviewing new baselines for every page. The CLI's automate docs point here instead.
export default async function Automate() {
  const requests = automateProgress(config.data.automateDir);
  return (
    <Frame current="/automate">
      <PageHead
        title="Automate a test case"
        lede="Paste a test case as manual steps, Gherkin, CSV, or a TestRail or Xray export. It is read back so you can check it, and nothing is saved here."
      />
      <AutomatePanel />
      {/* The cases aiqa automate has read on this machine, newest first; shown once there is one. */}
      {requests.length ? (
        <section aria-labelledby="automate-requests">
          <h2 id="automate-requests">Requests from aiqa automate</h2>
          {requests.some((r) => r.live) ? (
            <LiveUpdates
              src="/automate/events"
              label="each case moves on as the pipeline writes its files."
            />
          ) : null}
          <div className="aiqa-table-wrap">
            <table className="aiqa-table">
              <thead>
                <tr>
                  <th scope="col">Test case</th>
                  <th scope="col">Where it stands</th>
                  <th scope="col">Last change</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">
                      <span className="aiqa-mono">{r.id}</span> {r.title}
                    </th>
                    <td>
                      {STAGE_LABEL[r.stage]}
                      {r.reason ? `. ${r.reason}` : ''}
                    </td>
                    <td>{formatTime(r.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </Frame>
  );
}
