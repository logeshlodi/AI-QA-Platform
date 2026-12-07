import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect } from '@aiqa/expect';
import { test } from '@playwright/test';
import { z } from 'zod';

// @aiqa/expect: each matcher passing, and failing with a message that says what was there.
// Local pages and a local API, so nothing here depends on a demo site.

test.describe(
  'Custom matchers (@aiqa/expect)',
  { tag: ['@execution', '@regression', '@team-platform'] },
  () => {
    test('toShowToast waits for a live region with the text', async ({ page }) => {
      await page.setContent(`<main><button>Place order</button><div id="t" role="status"></div></main>
      <script>document.querySelector('button').onclick = () =>
        setTimeout(() => (document.getElementById('t').textContent = 'Order placed'), 300);</script>`);
      await page.getByRole('button', { name: 'Place order' }).click();
      await expect(page).toShowToast('Order placed');
      await expect(page).not.toShowToast('Payment failed', { timeout: 500 });
    });

    test('toHaveTableRow finds a row by the texts under its column headers', async ({ page }) => {
      await page.setContent(`<table><tr><th>Name</th><th>Price</th></tr>
      <tr><td>Backpack</td><td>$29.99</td></tr><tr><td>Bike light</td><td>$9.99</td></tr></table>`);
      const table = page.getByRole('table');
      await expect(table).toHaveTableRow({ Name: 'Backpack', Price: '$29.99' });
      await expect(table).toHaveTableRow({ Name: /light/ });
      await expect(table).not.toHaveTableRow({ Name: 'Backpack', Price: '$9.99' }, { timeout: 300 });
      await expect(expect(table).toHaveTableRow({ Name: 'Onesie' }, { timeout: 300 })).rejects.toThrow(
        'Bike light',
      );
    });

    test('toBeDownloaded checks the name and size of a finished download', async ({ page }) => {
      await page.setContent(
        '<a download="report.txt" href="data:text/plain,the quarterly numbers">Download report</a>',
      );
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('link', { name: 'Download report' }).click(),
      ]);
      await expect(download).toBeDownloaded({ name: /^report\.txt$/, minBytes: 10 });
      await expect(download).not.toBeDownloaded({ minBytes: 10_000 });
    });

    test('toMatchApiSchema checks the status and the body against a zod schema', async ({ request }) => {
      const server = http.createServer((req, res) => {
        res.writeHead(req.url === '/bad' ? 200 : 201, { 'content-type': 'application/json' });
        res.end(JSON.stringify(req.url === '/bad' ? { id: 'seven' } : { id: 7, name: 'Backpack' }));
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const product = z.object({ id: z.number().int(), name: z.string() });
      try {
        await expect(await request.get(`${base}/good`)).toMatchApiSchema(product, { status: 201 });
        const bad = await request.get(`${base}/bad`);
        await expect(expect(bad).toMatchApiSchema(product)).rejects.toThrow(/id: .*number[\s\S]*name:/);
      } finally {
        server.close();
      }
    });

    test('toPassAxe passes an accessible page and names what fails on another', async ({ page }) => {
      await page.setContent(
        '<html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1><p>Welcome.</p></main></body></html>',
      );
      await expect(page).toPassAxe();
      await page.setContent(
        '<html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1><img src="x.png"></main></body></html>',
      );
      await expect(expect(page).toPassAxe()).rejects.toThrow('image-alt');
    });
  },
);
