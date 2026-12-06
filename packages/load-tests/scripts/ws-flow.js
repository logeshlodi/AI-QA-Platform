// WebSocket load (profile ws): place an order over HTTP, then follow it on
// ws://.../orders/{id}/updates until the service says it is decided and closes the socket.
// 10 orders a second for 2 minutes. Objectives: decision within 2 s, the socket opens within 200 ms.
import { WebSocket } from 'k6/websockets';
import http from 'k6/http';
import { check } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import { BASE, WS_BASE } from './lib/config.js';
import { nextCustomer } from './lib/data.js';
import { anOrder, stockProducts } from './lib/orders.js';

const decided = new Trend('ws_order_decided', true);
const confirmed = new Rate('orders_confirmed');

export const options = {
  scenarios: {
    orders: {
      executor: 'constant-arrival-rate',
      rate: 10,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
  },
  thresholds: {
    ws_order_decided: ['p(95)<2000'],
    ws_connecting: ['p(95)<200'],
    orders_confirmed: ['rate>0.99'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  tags: { profile: 'ws' },
};

export const setup = () => ({ products: stockProducts() });

export default function ({ products }) {
  const order = anOrder(products, nextCustomer());
  const started = Date.now();
  const placed = http.post(`${BASE}/orders`, JSON.stringify(order), {
    headers: { 'Content-Type': 'application/json' },
    tags: { name: 'POST /orders' },
  });
  if (!check(placed, { 'order accepted (202)': (r) => r.status === 202 })) return;

  const ws = new WebSocket(`${WS_BASE}/orders/${order.id}/updates`);
  let final;
  ws.onmessage = (event) => {
    const update = JSON.parse(event.data);
    if (update.status !== 'pending') {
      final = update.status;
      decided.add(Date.now() - started);
    }
  };
  ws.onclose = () => {
    confirmed.add(final === 'confirmed');
    check(final, { 'order confirmed on the socket': (s) => s === 'confirmed' });
  };
  ws.onerror = (e) => console.error(`websocket error: ${e.error}`);
}
