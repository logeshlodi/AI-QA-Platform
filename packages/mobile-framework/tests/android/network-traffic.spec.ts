import { expect, onGrid, test } from '../../src/fixtures';
import { routeDeviceThrough, startTrafficRecorder, summarizeTraffic } from '../../src/traffic';

// The app's own network traffic, seen from outside the app (MASVS-NETWORK-1): everything it sends
// leaves the phone encrypted, and it talks to the hosts it is expected to. The recorder does not
// decrypt; it sees where each connection goes and every unencrypted request in full.

const WEBVIEW = /^WEBVIEW_/;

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
      try {
        await screens.nav.open('Webview');
        await expect(async () => {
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
      const summary = summarizeTraffic(recorder.records);
      await testInfo.attach('traffic.json', {
        body: JSON.stringify(summary, null, 2),
        contentType: 'application/json',
      });
      expect(summary.cleartext, 'requests sent without TLS').toEqual([]);
    });
  },
);
