// Test data: unique customers from a CSV file, shared read-only by every virtual user.
import { SharedArray } from 'k6/data';
import exec from 'k6/execution';

// open() reads relative to this file, in k6's init context. Plain split: the file has no quoted fields.
export const customers = new SharedArray('customers', () =>
  open('../../data/customers.csv')
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split(',')[0]),
);

/** A different customer for each iteration of the test, in turn: no two VUs share one at a time. */
export const nextCustomer = () => customers[exec.scenario.iterationInTest % customers.length];
