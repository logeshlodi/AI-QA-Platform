import { spawn } from 'node:child_process';
import path from 'node:path';
import { PACKAGE_DIR } from '../../src/config';
import { expect, test } from '../../src/web-fixtures';

// A customer on a phone places orders while the order service is under load: Chrome on the
// emulator opens a page that orders through our own order service (fixtures/web/order.html, /api/
// passed on by the test site), while k6 runs the `load` profile against the same service (ramp to
// 20 orders a second, hold two minutes; packages/load-tests). Load is aimed at our service only.
//
// Needs the stack: `pnpm stack:up`. Without it the test skips, as a site that is down does.

const SERVICE = process.env.ORDER_SERVICE_URL ?? 'http://localhost:8088';
const ROOT = path.resolve(PACKAGE_DIR, '..', '..');

/** How far k6 is into its run: its progress lines read `running (1m05.0s), 020/100 VUs, …`. */
function k6Seconds(log: string): number {
  const last = [...log.matchAll(/running \((\d+)m(\d+(?:\.\d+)?)s\)/g)].at(-1);
  return last ? Number(last[1]) * 60 + Number(last[2]) : 0;
}

async function serviceIsUp(): Promise<boolean> {
  return fetch(`${SERVICE}/health`).then(
    (r) => r.ok,
    () => false,
  );
}

test.describe(
  'Ordering from the phone while the service is under load',
  { tag: ['@mobile', '@android', '@web', '@performance'] },
  () => {
    test('each order the customer places is confirmed within 5 s while k6 runs the load profile', async ({
      chrome,
      site,
    }, testInfo) => {
      test.skip(!(await serviceIsUp()), `The order service is not running at ${SERVICE}: pnpm stack:up`);
      // k6 takes about four minutes; the orders are placed during its ramp and hold.
      test.setTimeout(10 * 60_000);

      // pnpm is a .cmd file on Windows, which Node starts only through a shell; the arguments are fixed.
      const k6 = spawn('pnpm', ['--filter', '@aiqa/load-tests', 'start', 'load'], {
        cwd: ROOT,
        shell: process.platform === 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let k6Log = '';
      k6.stdout.on('data', (chunk: Buffer) => (k6Log += chunk.toString()));
      k6.stderr.on('data', (chunk: Buffer) => (k6Log += chunk.toString()));
      const k6Exit = new Promise<number | null>((resolve) => k6.on('exit', resolve));

      try {
        await test.step('k6 has stocked the shop and is into its ramp', async () => {
          await expect
            .poll(async () => (await fetch(`${SERVICE}/products/LOAD-001`).catch(() => undefined))?.status, {
              message: 'LOAD-001 stocked by k6 setup()',
              timeout: 180_000,
              intervals: [5_000],
            })
            .toBe(200);
        });

        const times: number[] = [];
        for (let n = 1; n <= 3; n++) {
          // One order every 20 s of k6's run, at 45, 65 and 85 s: the service is busy each time.
          await expect
            .poll(() => k6Seconds(k6Log), {
              message: `k6 ${25 + 20 * n} s into its run`,
              timeout: 180_000,
              intervals: [2_000],
            })
            .toBeGreaterThan(25 + 20 * n);
          await test.step(`order ${n}`, async () => {
            await chrome.url(`${site.url}order.html`);
            await chrome.$('#place').click();
            await expect
              .poll(() => chrome.$('#result').getText(), { timeout: 20_000 })
              .toMatch(/^Order (confirmed|rejected) in \d+ ms$/);
            expect(await chrome.$('#result').getText()).toMatch(/^Order confirmed/);
            times.push(Number(await chrome.$('#result').getAttribute('data-ms')));
            expect(times.at(-1), 'ms from tap to confirmation').toBeLessThan(5_000);
          });
        }
        testInfo.annotations.push(
          { type: 'orders under load (ms)', description: times.join(', ') },
          { type: 'metric', description: `mobile_order_under_load_max_ms=${Math.max(...times)}` },
        );
      } finally {
        // k6 runs to its end, so nothing is left running; its own pass or fail belongs to the load suite.
        const limit = AbortSignal.timeout(300_000);
        const code = await Promise.race([
          k6Exit,
          new Promise<'timeout'>((resolve) => limit.addEventListener('abort', () => resolve('timeout'))),
        ]);
        if (code === 'timeout') k6.kill();
        testInfo.annotations.push({ type: 'k6 load profile', description: `exit ${code}` });
        await testInfo.attach('k6.log', { body: k6Log.slice(-20_000), contentType: 'text/plain' });
      }
    });
  },
);
