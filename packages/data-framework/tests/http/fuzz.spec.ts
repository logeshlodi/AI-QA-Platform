import { anOrder, seededFaker } from '@aiqa/test-data-engine';
import { expect, test } from '../../src/fixtures';

// Fuzzing POST /orders: valid orders with one part broken at random (a field dropped, a value of the
// wrong type, a number out of range, odd text), made from the test's seed. Whatever the body, the
// service must answer 202 or a 4xx, never a 5xx, and stay ready. A failure names the case and the
// seed: AIQA_SEED=<seed> replays the same bodies.

const CASES = 60;
const WEIRD: unknown[] = [
  null,
  true,
  -1,
  0,
  1.5,
  2 ** 53,
  -(2 ** 31),
  '',
  ' ',
  '\u0000',
  'é€😀',
  'x'.repeat(5000),
  [],
  {},
  [[[]]],
  { $gt: '' },
  '1; DROP TABLE orders',
  '../../etc/passwd',
];

type Body = Record<string, unknown> & { lines: Record<string, unknown>[] };

test.describe('Fuzzing the order API', { tag: ['@security', '@http', '@regression', '@team-orders'] }, () => {
  test(`${CASES} broken order bodies get 202 or 4xx, never 5xx`, async ({ service, seed }) => {
    test.setTimeout(60_000);
    const faker = seededFaker(seed);
    for (let n = 1; n <= CASES; n++) {
      const { id, customerId, currency, totalCents, lines } = anOrder(seed + n).build();
      const body: Body = { id, customerId, currency, totalCents, lines: lines.map((l) => ({ ...l })) };
      // Break the order itself, or one of its lines, in one of three ways.
      const target: Record<string, unknown> = faker.datatype.boolean()
        ? body
        : faker.helpers.arrayElement(body.lines);
      const field = faker.helpers.arrayElement(Object.keys(target));
      const how = faker.helpers.arrayElement(['drop', 'replace', 'extra'] as const);
      if (how === 'drop') delete target[field];
      else if (how === 'replace') target[field] = faker.helpers.arrayElement(WEIRD);
      else target[faker.string.alpha(6)] = faker.helpers.arrayElement(WEIRD);

      const response = await service.post('/orders', {
        headers: { accept: 'application/problem+json' },
        data: body,
      });
      const label = `case ${n} (seed ${seed}): ${how} ${field} -> ${response.status()}`;
      expect(response.status(), label).toBeLessThan(500);
      // A refusal says why in problem details, as the caller asked.
      const problem = (response.headers()['content-type'] ?? '').includes('problem+json');
      expect(response.status() < 400 || problem, `${label}: refusal as problem details`).toBe(true);
    }
    expect((await service.get('/readyz')).status()).toBe(200);
  });
});
