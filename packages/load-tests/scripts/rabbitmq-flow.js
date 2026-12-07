// RabbitMQ load (profile rabbitmq), over STOMP on RabbitMQ's Web-STOMP plugin (k6's built-in
// WebSocket client). xk6-amqp, the AMQP 0-9-1 extension, is unmaintained since 2023 and does not
// build against k6 v2, so the broker is reached through its STOMP gateway instead. Two kinds of work,
// 2 minutes each:
//   notify:  place an order over HTTP and wait for its order.confirmed notification on the
//            orders.events exchange: the service's fan-out under load (p95 under 2.5 s).
//   publish: 50 messages a second straight to a queue, each with a receipt: the broker's own
//            publish latency (p95 under 100 ms).
import { WebSocket } from 'k6/websockets';
import http from 'k6/http';
import { check } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { BASE } from './lib/config.js';
import { nextCustomer } from './lib/data.js';
import { anOrder, stockProducts } from './lib/orders.js';

// RabbitMQ's Web-STOMP inside the compose network, which has no TLS; the profile never leaves the machine.
const STOMP = __ENV.STOMP_URL || 'ws://rabbitmq:15674/ws'; // NOSONAR
const notified = new Trend('rabbitmq_notified', true);
const published = new Trend('rabbitmq_publish_receipt', true);
const delivered = new Rate('rabbitmq_notifications_delivered');
const sent = new Counter('rabbitmq_messages_published');

export const options = {
  scenarios: {
    notify: {
      executor: 'constant-arrival-rate',
      rate: 5,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 20,
      maxVUs: 60,
      exec: 'notify',
    },
    publish: {
      executor: 'constant-arrival-rate',
      rate: 50,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 10,
      maxVUs: 50,
      exec: 'publish',
    },
  },
  thresholds: {
    rabbitmq_notified: ['p(95)<2500'],
    rabbitmq_notifications_delivered: ['rate>0.99'],
    rabbitmq_publish_receipt: ['p(95)<100'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  tags: { profile: 'rabbitmq' },
};

/** A STOMP frame: command, headers, blank line, body, NUL. */
export const frame = (command, headers = {}, body = '') =>
  `${command}\n${Object.entries(headers)
    .map(([k, v]) => `${k}:${v}`)
    .join('\n')}\n\n${body}\0`;
/** The command and body of a frame as the broker sends it. */
export function parse(data) {
  const [head, ...rest] = data.replace(/\0$/, '').split('\n\n');
  const lines = head.replace(/^\n+/, '').split('\n');
  return {
    command: lines[0],
    headers: Object.fromEntries(lines.slice(1).map((l) => l.split(':', 2))),
    body: rest.join('\n\n'),
  };
}

export const setup = () => ({ products: stockProducts() });

/** Subscribes to order.confirmed, places an order, waits for its notification (10 s at most). */
export function notify({ products }) {
  const order = anOrder(products, nextCustomer());
  const ws = new WebSocket(STOMP, ['v12.stomp']);
  let started = 0;
  let got = false;
  const timeout = setTimeout(() => ws.close(), 10_000);
  ws.onopen = () =>
    ws.send(frame('CONNECT', { 'accept-version': '1.2', host: '/', login: 'guest', passcode: 'guest' }));
  ws.onmessage = (event) => {
    const f = parse(event.data);
    if (f.command === 'CONNECTED') {
      ws.send(
        frame('SUBSCRIBE', {
          id: 'n',
          destination: '/exchange/orders.events/order.confirmed',
          ack: 'auto',
          receipt: 'subscribed',
        }),
      );
    } else if (f.command === 'RECEIPT' && f.headers['receipt-id'] === 'subscribed') {
      started = Date.now();
      const res = http.post(`${BASE}/orders`, JSON.stringify(order), {
        headers: { 'Content-Type': 'application/json' },
        tags: { name: 'POST /orders' },
      });
      if (!check(res, { 'order accepted (202)': (r) => r.status === 202 })) ws.close();
    } else if (f.command === 'MESSAGE' && f.body.includes(order.id)) {
      got = true;
      notified.add(Date.now() - started);
      ws.close();
    }
  };
  ws.onclose = () => {
    clearTimeout(timeout);
    delivered.add(got);
    check(got, { 'notification received': (g) => g });
  };
}

/** One message to a durable queue, timed until the broker's receipt says it has it. */
export function publish() {
  const ws = new WebSocket(STOMP, ['v12.stomp']);
  let started = 0;
  let ok = false;
  const timeout = setTimeout(() => ws.close(), 5_000);
  ws.onopen = () =>
    ws.send(frame('CONNECT', { 'accept-version': '1.2', host: '/', login: 'guest', passcode: 'guest' }));
  ws.onmessage = (event) => {
    const f = parse(event.data);
    if (f.command === 'CONNECTED') {
      started = Date.now();
      ws.send(
        frame(
          'SEND',
          {
            destination: '/queue/k6-load',
            persistent: 'true',
            receipt: 'sent',
            'content-type': 'application/json',
          },
          '{"load":true}',
        ),
      );
    } else if (f.command === 'RECEIPT') {
      ok = true;
      published.add(Date.now() - started);
      sent.add(1);
      ws.close();
    }
  };
  ws.onclose = () => {
    clearTimeout(timeout);
    check(ok, { 'publish receipted': (o) => o });
  };
}
