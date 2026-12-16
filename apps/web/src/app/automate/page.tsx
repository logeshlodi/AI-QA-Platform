import type { Metadata } from 'next';
import { Frame, PageHead } from '../_components/Frame';
import { AutomatePanel } from './AutomatePanel';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Automate a test case' };

// Not in the navigation yet: the page screenshots compare the whole menu, so adding a link means
// reviewing new baselines for every page. The CLI's automate docs point here instead.
export default async function Automate() {
  return (
    <Frame current="/automate">
      <PageHead
        title="Automate a test case"
        lede="Paste a test case as manual steps, Gherkin, CSV, or a TestRail or Xray export. It is read back so you can check it, and nothing is saved here."
      />
      <AutomatePanel />
    </Frame>
  );
}
