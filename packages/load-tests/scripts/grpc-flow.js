// gRPC load (profile grpc): orders placed with PlaceOrder and followed with the WatchOrder server
// stream until decided, at 10 a second for 2 minutes. Per-protocol objectives: PlaceOrder p95 under
// 300 ms, the stream's decision within 2 s, no failed calls.
import grpc from 'k6/net/grpc';
import { check } from 'k6';
import exec from 'k6/execution';
import { Rate, Trend } from 'k6/metrics';
import { GRPC_ADDR } from './lib/config.js';
import { nextCustomer } from './lib/data.js';
import { anOrder, stockProducts } from './lib/orders.js';

const client = new grpc.Client();
client.load(['/proto'], 'orders.proto'); // apps/order-service/proto, mounted by the runner

const decided = new Trend('grpc_order_decided', true);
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
    'grpc_req_duration{name:PlaceOrder}': ['p(95)<300'],
    grpc_order_decided: ['p(95)<2000'],
    orders_confirmed: ['rate>0.99'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  tags: { profile: 'grpc' },
};

export const setup = () => ({ products: stockProducts() });

export default function ({ products }) {
  if (exec.vu.iterationInScenario === 0) client.connect(GRPC_ADDR, { plaintext: true });
  const o = anOrder(products, nextCustomer());
  const started = Date.now();
  const res = client.invoke(
    'aiqa.orders.v1.Orders/PlaceOrder',
    {
      id: o.id,
      customer_id: o.customerId,
      currency: o.currency,
      total_cents: o.totalCents,
      lines: o.lines.map((l) => ({ sku: l.sku, quantity: l.quantity, unit_price_cents: l.unitPriceCents })),
    },
    { tags: { name: 'PlaceOrder' } },
  );
  if (!check(res, { 'PlaceOrder OK': (r) => r && r.status === grpc.StatusOK })) return;

  const stream = new grpc.Stream(client, 'aiqa.orders.v1.Orders/WatchOrder', { timeout: '10s' });
  let final;
  stream.on('data', (update) => {
    if (update.status !== 'ORDER_STATUS_PENDING') {
      final = update.status;
      decided.add(Date.now() - started);
    }
  });
  stream.on('end', () => {
    confirmed.add(final === 'ORDER_STATUS_CONFIRMED');
    check(final, { 'order confirmed on the stream': (s) => s === 'ORDER_STATUS_CONFIRMED' });
  });
  stream.write({ id: o.id });
  stream.end();
}
