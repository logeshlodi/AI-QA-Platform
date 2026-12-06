// The comparison scenario in k6: 5 orders a second for a minute (open model), each polled until
// confirmed. The same as compare/jmeter, compare/gatling and compare/locust (compare/README.md).
import { anOrder, placeAndAwait, stockProducts } from '../../scripts/lib/orders.js';

export const options = {
  scenarios: {
    orders: {
      executor: 'constant-arrival-rate',
      rate: 5,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 10,
      maxVUs: 50,
    },
  },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  thresholds: { 'http_req_duration{name:POST /orders}': ['p(95)>=0'] },
};
export const setup = () => ({ products: stockProducts() });
export default ({ products }) => placeAndAwait(anOrder(products, crypto.randomUUID()));
