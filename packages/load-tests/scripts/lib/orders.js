// The order service's HTTP API as a customer, a browsing customer and a catalogue admin use it.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { BASE } from './config.js';
import { adminHeaders } from './auth.js';
import { observe } from './slo.js';

const json = { 'Content-Type': 'application/json' };

/** From POST /orders until the order reads "confirmed". Tagged with the run's phase. */
export const endToEnd = new Trend('order_end_to_end', true);
/** Share of accepted orders that were confirmed within the polling window. */
export const confirmed = new Rate('orders_confirmed');
/** Orders the service answered 202: the runner checks each one reached the database. */
export const accepted = new Counter('orders_accepted');
/** Readings thrown away because the clock went backwards (seen in Docker's VM under heavy load). */
const clockJumps = new Counter('clock_jumps');

export const PRODUCTS = 20;

/** Stocks the shop with plenty of everything, so no order fails on stock. Runs once, in setup(). */
export function stockProducts() {
  const products = [];
  for (let i = 1; i <= PRODUCTS; i++) {
    const product = { sku: `LOAD-${String(i).padStart(3, '0')}`, priceCents: 500 + i * 125 };
    const res = http.put(
      `${BASE}/products/${product.sku}`,
      JSON.stringify({ name: `Load test product ${i}`, priceCents: product.priceCents, stock: 100_000_000 }),
      { headers: adminHeaders(), tags: { name: 'PUT /products/:sku' } },
    );
    if (res.status !== 200 && res.status !== 201)
      throw new Error(`stocking ${product.sku} failed: ${res.status} ${res.body}`);
    products.push(product);
  }
  return products;
}

/** One order for this customer: one to three different products, one to three of each. */
export function anOrder(products, customerId) {
  const count = 1 + Math.floor(Math.random() * 3);
  const picked = [...products].sort(() => Math.random() - 0.5).slice(0, count);
  const lines = picked.map((p) => ({
    sku: p.sku,
    quantity: 1 + Math.floor(Math.random() * 3),
    unitPriceCents: p.priceCents,
  }));
  return {
    id: crypto.randomUUID(),
    customerId,
    currency: 'USD',
    totalCents: lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0),
    lines,
  };
}

/**
 * Places the order and waits for its outcome, polling GET /orders/:id (404 = "not yet"): first after
 * 25 ms, then 1.5 times longer each time up to 500 ms, for at most windowS seconds. Fine-grained
 * while the service is fast, without flooding it with reads when it falls behind.
 * Returns "confirmed", "rejected", "late" (no outcome within the window) or "refused" (not 202).
 */
export function placeAndAwait(order, { windowS = 10, tags = {}, base = BASE, params = {} } = {}) {
  const started = Date.now();
  const placed = http.post(`${base}/orders`, JSON.stringify(order), {
    ...params,
    headers: json,
    tags: { name: 'POST /orders', ...tags },
    // 503 is the service saying "Kafka is down, try later": counted, but not a broken request.
    responseCallback: http.expectedStatuses(202, 503),
  });
  observe(placed, 'POST /orders', placed.status === 202);
  if (!check(placed, { 'order accepted (202)': (r) => r.status === 202 })) return 'refused';
  accepted.add(1);

  let status;
  let wait = 0.025;
  for (let waited = 0; waited < windowS && !status; waited += wait, wait = Math.min(wait * 1.5, 0.5)) {
    sleep(wait);
    const res = http.get(`${base}/orders/${order.id}`, {
      ...params,
      tags: { name: 'GET /orders/:id', ...tags },
      responseCallback: http.expectedStatuses(200, 404),
    });
    observe(res, 'GET /orders/:id', res.status === 200 || res.status === 404);
    if (res.status === 200) status = res.json('status');
  }
  const elapsed = Date.now() - started;
  if (!status) return 'late';
  if (elapsed >= 0) endToEnd.add(elapsed, tags);
  else clockJumps.add(1);
  return status;
}

/** A customer looking through their order history, page by page. */
export function browseHistory(customerId, pages = 2, base = BASE) {
  let after = '';
  for (let page = 0; page < pages; page++) {
    const res = http.get(`${base}/customers/${customerId}/orders?limit=20${after ? `&after=${after}` : ''}`, {
      tags: { name: 'GET /customers/:id/orders' },
    });
    const ok = check(res, { 'history page (200)': (r) => r.status === 200 });
    observe(res, 'GET /customers/:id/orders', ok);
    const next = ok ? res.json('next') : undefined;
    if (!next) return;
    after = encodeURIComponent(next);
  }
}

/** A catalogue admin repricing a product: the one authenticated call, with a cached token. */
export function repriceProduct(products) {
  const p = products[Math.floor(Math.random() * products.length)];
  const res = http.put(
    `${BASE}/products/${p.sku}`,
    JSON.stringify({ name: `Load test product ${p.sku}`, priceCents: p.priceCents, stock: 100_000_000 }),
    { headers: adminHeaders(), tags: { name: 'PUT /products/:sku' } },
  );
  observe(res, 'PUT /products/:sku', check(res, { 'product saved (200)': (r) => r.status === 200 }));
}
