// The app's network traffic seen from outside (MASVS-NETWORK-1): everything leaves encrypted, to
// the expected hosts.
import { expect, onGrid, test } from '../../src/fixtures';
import {
  routeDeviceThrough,
  splitPhoneTraffic,
  type TrafficRecord,
  startTrafficRecorder,
  summarizeTraffic,
  unexpectedHosts,
  waitForQuiet,
} from '../../src/traffic';

// The app's own network traffic, seen from outside the app (MASVS-NETWORK-1): everything it sends
// leaves the phone encrypted, and it talks to the hosts it is expected to. The recorder does not
// decrypt; it sees where each connection goes and every unencrypted request in full.

const WEBVIEW = /^WEBVIEW_/;

// What webdriver.io's page talks to, as recorded on the emulator (traffic.json, 8 Dec): its own
// site, Algolia for the docs search, Mendable for its AI chat, and GitHub for stars and avatars.
// A host outside this list is a new third party getting the user's traffic: look before adding it.
const EXPECTED_HOSTS = [
  '.webdriver.io',
  '.algolia.net',
  'api.mendable.ai',
  'api.github.com',
  'raw.githubusercontent.com',
  'avatars.githubusercontent.com',
];

test.describe(
  'What the app sends over the network',
  { tag: ['@mobile', '@android', '@security', '@team-mobile'] },
  () => {
    // The device's global proxy is set through adb shell, which the cloud grids do not allow.
    test.skip(onGrid(), 'Needs adb shell and adb reverse: emulator and local devices only.');

    test('opening the web page inside the app sends nothing unencrypted', async ({
      screens,
      driver,
    }, testInfo) => {
      const recorder = await startTrafficRecorder();
      const unroute = await routeDeviceThrough(driver, recorder.port);
      // The new proxy makes Android check the network at once; that check is the phone's, not the
      // web page's, so measuring starts once it is over. What came before is attached below.
      let beforeOpening: TrafficRecord[] = [];
      try {
        await waitForQuiet(recorder);
        beforeOpening = recorder.records.splice(0);
        await screens.nav.open('Webview');
        await expect(async () => {
          // A switch to the context Appium is already in does nothing, so each try starts from
          // NATIVE_APP: Appium then checks the webview again and restarts a Chromedriver that broke.
          await driver.switchContext('NATIVE_APP');
          const webview = (await driver.getContexts()).map(String).find((c) => WEBVIEW.test(c));
          expect(webview, 'a WEBVIEW context').toBeDefined();
          await driver.switchContext(webview!);
          expect(await driver.getUrl()).toContain('webdriver.io');
        }).toPass({ intervals: [2_000, 5_000], timeout: 90_000 });
        // The page's own requests went through the proxy: its host is among the tunnels.
        await expect.poll(() => summarizeTraffic(recorder.records).hosts).toContain('webdriver.io');
      } finally {
        await driver.switchContext('NATIVE_APP');
        await unroute();
        await recorder.close();
      }
      // The proxy covers the whole phone, so Android's own background requests are set aside and
      // attached on their own: the checks below are about what the app sends.
      const { app: appRecords, phone } = splitPhoneTraffic(recorder.records);
      const summary = summarizeTraffic(appRecords);
      await testInfo.attach('traffic.json', {
        body: JSON.stringify(summary, null, 2),
        contentType: 'application/json',
      });
      await testInfo.attach('phone-own-traffic.json', {
        body: JSON.stringify(summarizeTraffic([...beforeOpening, ...phone]), null, 2),
        contentType: 'application/json',
      });
      testInfo.annotations.push(
        {
          type: 'network (opening the web page)',
          description: `${Math.round(summary.bytesReceived / 1024)} KB down, ${Math.round(summary.bytesSent / 1024)} KB up, ${summary.hosts.length} hosts`,
        },
        {
          type: 'metric',
          description: `mobile_webview_download_kb=${Math.round(summary.bytesReceived / 1024)}`,
        },
      );
      expect(summary.cleartext, 'requests sent without TLS').toEqual([]);
      // The hosts the page is expected to talk to (seen on the first recorded run); anything else is a
      // new third party sending or receiving the user's data, which someone should look at.
      expect(unexpectedHosts(summary.hosts, EXPECTED_HOSTS), 'hosts nobody expected').toEqual([]);
      // What a user on a metered plan pays to open the tab once.
      expect(summary.bytesReceived, 'bytes downloaded').toBeLessThan(15 * 1024 * 1024);
    });
  },
);
