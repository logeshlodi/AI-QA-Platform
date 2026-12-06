// Browser load (profile browser): 5 rising to 10 real Chromium users on the web app, each signing in
// through Keycloak as the dashboard viewer and opening the dashboard, flaky tests and heals pages.
// k6 records each page's Web Vitals; the gate is Google's "good" line at p75.
//
// Runs in the cluster (pnpm k8s:test load browser), in k6's browser image, on the node's network:
// the web app sends the browser to Keycloak at localhost:30180, which only the node can reach.
// WEB_URL: http://localhost:30200
import { browser } from 'k6/browser';
import { check } from 'k6';

const WEB = __ENV.WEB_URL || 'http://localhost:30200';
const USER = { username: 'qa-viewer', password: 'dev-only-qa-viewer-password' }; // the realm's published dev-only user

export const options = {
  scenarios: {
    viewers: {
      executor: 'ramping-vus',
      startVUs: 5,
      stages: [
        { target: 10, duration: '1m' },
        { target: 10, duration: '2m' },
      ],
      options: { browser: { type: 'chromium' } },
    },
  },
  thresholds: {
    browser_web_vital_lcp: ['p(75)<2500'],
    browser_web_vital_cls: ['p(75)<0.1'],
    browser_web_vital_fcp: ['p(75)<1800'],
    browser_web_vital_ttfb: ['p(75)<800'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(75)', 'p(90)', 'p(95)', 'p(99)', 'max'],
  tags: { profile: 'browser' },
};

export default async function () {
  const page = await browser.newPage();
  try {
    await page.goto(WEB);
    await page.locator('#username').fill(USER.username);
    await page.locator('#password').fill(USER.password);
    await Promise.all([page.waitForNavigation(), page.locator('#kc-login').click()]);
    const heading = await page.locator('h1').textContent();
    check(heading, { 'signed in to the dashboard': (h) => (h ?? '').includes('Overview') });
    for (const route of ['/flaky', '/heals']) {
      await page.goto(`${WEB}${route}`);
      check(await page.locator('h1').isVisible(), { [`${route} shows its heading`]: (v) => v });
    }
  } finally {
    await page.close();
  }
}
