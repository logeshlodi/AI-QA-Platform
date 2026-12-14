import { expect, freshProducts, test } from '../../src/fixtures';

// OWASP API Top 10, injection (API8 in 2019, folded into the 2023 list's API8 and API10 cases):
// SQL, NoSQL, path traversal and template payloads in every place a caller controls (path, query,
// JSON body, header). Each one is refused as bad input or stored as plain data; none reaches a query
// or a template, and none makes the service fail (no 500, no stack trace in the answer).

const SQL = ["' OR '1'='1", '1; DROP TABLE products; --', "'); DELETE FROM orders; --"];
const TEMPLATES = ['{{7*7}}', '${7*7}', '<%= 7*7 %>', '#{7*7}'];

const leaksInternals = (text: string) =>
  /at \S+ \(|node_modules|SELECT |syntax error|pg_|MongoServerError|stack/i.test(text);

test.describe(
  'OWASP: injection payloads are data, never code',
  { tag: ['@security', '@http', '@regression'] },
  () => {
    test('payloads in the path and the query are refused as bad input, without an error', async ({
      service,
    }) => {
      const id = crypto.randomUUID();
      const calls = [
        ...SQL.map((p) => `/customers/${encodeURIComponent(p)}/orders`),
        ...SQL.map((p) => `/customers/${id}/orders?status=${encodeURIComponent(`confirmed${p}`)}`),
        ...SQL.map((p) => `/customers/${id}/orders?sort=${encodeURIComponent(p)}`),
        ...SQL.map(
          (p) =>
            `/customers/${id}/orders?after=${Buffer.from(`2026-01-01T00:00:00Z|${p}`).toString('base64url')}`,
        ),
        ...SQL.map((p) => `/orders/${encodeURIComponent(p)}`),
        '/products/..%2F..%2Fetc%2Fpasswd',
        '/products/%00',
      ];
      for (const url of calls) {
        const answer = await service.get(url);
        expect([400, 404], url).toContain(answer.status());
        expect(leaksInternals(await answer.text()), url).toBe(false);
      }
    });

    test('SQL and template text in a product name is stored and returned exactly as sent', async ({
      catalogAdmin,
      db,
      seed,
      service,
    }) => {
      const names = [...SQL, ...TEMPLATES];
      const products = freshProducts(seed, names.length);
      try {
        for (const [i, name] of names.entries()) {
          const sku = products[i]!.sku;
          const saved = await catalogAdmin.put(`/products/${sku}`, {
            data: { name, priceCents: 100, stock: 1 },
          });
          expect(saved.status(), name).toBe(201);
          expect((await (await service.get(`/products/${sku}`)).json()).name, name).toBe(name);
        }
        // Nothing ran: the tables the payloads named are still there, with their rows.
        const { rows } = await db.query<{ n: string }>(
          'SELECT count(*) AS n FROM products WHERE sku = ANY($1)',
          [products.map((p) => p.sku)],
        );
        expect(Number(rows[0]!.n)).toBe(names.length);
      } finally {
        await db.query('DELETE FROM products WHERE sku = ANY($1)', [products.map((p) => p.sku)]);
      }
    });

    test('NoSQL operators and prototype keys in a JSON body are refused by the schema', async ({
      service,
    }) => {
      const order = {
        id: crypto.randomUUID(),
        currency: 'USD',
        totalCents: 100,
        lines: [{ sku: 'MUG-01', quantity: 1, unitPriceCents: 100 }],
      };
      for (const customerId of [{ $ne: null }, { $gt: '' }, { $where: 'sleep(1000)' }]) {
        const answer = await service.post('/orders', { data: { ...order, customerId } });
        expect(answer.status(), JSON.stringify(customerId)).toBe(400);
      }
      const polluted = await service.post('/orders', {
        headers: { 'content-type': 'application/json' },
        data: `{"id":"${order.id}","customerId":"${crypto.randomUUID()}","currency":"USD","totalCents":100,"lines":[],"__proto__":{"admin":true}}`,
      });
      expect(polluted.status()).toBe(400);
      expect(leaksInternals(await polluted.text())).toBe(false);
    });

    test('a request id carrying injection text is not reflected as given into the answer', async ({
      service,
    }) => {
      // The id is echoed for correlation, so it must be checked: a log or header injection otherwise.
      const answer = await service.get(`/orders/${crypto.randomUUID()}`, {
        headers: { 'x-request-id': "<script>alert(1)</script>' OR 1=1" },
      });
      expect(answer.headers()['x-request-id']).not.toContain('<script>');
      expect(answer.headers()['x-request-id']).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    });

    test('a webhook URL cannot point the service at itself, the cloud metadata service or a file', async ({
      catalogAdmin,
    }) => {
      for (const url of [
        'file:///etc/passwd',
        'http://169.254.169.254/latest/meta-data',
        'http://localhost:8088/orders',
        'gopher://wiremock:8080/',
      ]) {
        const answer = await catalogAdmin.post('/webhooks', { data: { url } });
        expect([400, 404], url).toContain(answer.status());
      }
    });
  },
);

test.describe(
  'OWASP API8: CORS, no other site may read or write through a browser',
  { tag: ['@security', '@http'] },
  () => {
    const origin = 'https://evil.example';

    test('reads from another origin get no Access-Control-Allow-Origin, so the browser hides them', async ({
      service,
    }) => {
      for (const path of [
        `/orders/${crypto.randomUUID()}`,
        `/customers/${crypto.randomUUID()}/orders`,
        '/openapi.json',
      ]) {
        const answer = await service.get(path, { headers: { origin } });
        expect(answer.headers()['access-control-allow-origin'], path).toBeUndefined();
        expect(answer.headers()['access-control-allow-credentials'], path).toBeUndefined();
      }
    });

    test('a preflight for a write from another origin is not granted', async ({ service }) => {
      for (const [method, path] of [
        ['PUT', '/products/MUG-01'],
        ['POST', '/orders'],
        ['DELETE', `/webhooks/${crypto.randomUUID()}`],
      ] as const) {
        const preflight = await service.fetch(path, {
          method: 'OPTIONS',
          headers: {
            origin,
            'access-control-request-method': method,
            'access-control-request-headers': 'authorization, content-type',
          },
        });
        expect(preflight.headers()['access-control-allow-origin'], `${method} ${path}`).toBeUndefined();
        expect(preflight.headers()['access-control-allow-methods'], `${method} ${path}`).toBeUndefined();
      }
    });
  },
);
