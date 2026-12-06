// Kafka producer load (profile kafka): orders written straight onto orders.placed with xk6-kafka
// (in k6 built with the extension: infrastructure/docker/k6/Dockerfile), bypassing the HTTP API, so the
// consumer side (the service reading, saving and confirming) is what is loaded: 100 orders a second
// for 2 minutes, then every one of them must be confirmed (the runner checks the database).
import { SCHEMA_TYPE_STRING, SchemaRegistry, Writer } from 'k6/x/kafka';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { nextCustomer } from './lib/data.js';
import { anOrder, stockProducts } from './lib/orders.js';

const BROKERS = (__ENV.KAFKA_BROKERS || 'kafka:19092').split(',');
// One message per write, sent at once (batchTimeout in nanoseconds: 5 ms, librdkafka's linger.ms),
// acknowledged by every in-sync replica (acks=all), keyed by order id like the service's own
// producer: librdkafka's default partitioner hashes the key (the balancer option is refused).
const writer = new Writer({
  brokers: BROKERS,
  topic: 'orders.placed',
  batchTimeout: 5_000_000,
  requiredAcks: -1,
});
const registry = new SchemaRegistry();
const bytes = (data) => registry.serialize({ data, schemaType: SCHEMA_TYPE_STRING });
const produced = new Counter('orders_accepted');

export const options = {
  scenarios: {
    produce: {
      executor: 'constant-arrival-rate',
      rate: 100,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
  },
  thresholds: {
    kafka_writer_error_count: ['count==0'],
    kafka_writer_write_seconds: ['p(95)<100'], // a time metric: k6 reports it in ms
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  tags: { profile: 'kafka' },
};

export const setup = () => ({ products: stockProducts() });

export default function ({ products }) {
  const order = anOrder(products, nextCustomer());
  let error;
  try {
    writer.produce({ messages: [{ key: bytes(order.id), value: bytes(JSON.stringify(order)) }] });
    produced.add(1);
  } catch (e) {
    error = e;
  }
  check(error, { 'order written to orders.placed': (e) => !e });
}

export function teardown() {
  writer.close();
}
