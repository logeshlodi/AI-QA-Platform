import type { Faker } from '@faker-js/faker';
import { seededFaker } from './random';

/**
 * Property-based testing without another dependency: a property is a statement that must hold for
 * every input, checked against many inputs made from a seed. When one fails, the error names the
 * seed and the run, and shows the input, so `AIQA_SEED=<seed>` replays exactly that case. There is
 * no shrinking: the generators below keep inputs small enough to read as they are.
 */

export interface PropertyOptions {
  /** The seed the inputs are made from (default 1, or AIQA_SEED when set). */
  seed?: number;
  /** How many inputs to try (default 200). */
  runs?: number;
}

/** Checks the property against `runs` inputs; throws on the first that fails, naming how to replay it. */
export function forAll<T>(
  generate: (faker: Faker) => T,
  property: (input: T) => void,
  options: PropertyOptions = {},
): void {
  const fromEnv = Number(process.env.AIQA_SEED);
  const seed = options.seed ?? (Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : 1);
  const runs = options.runs ?? 200;
  // One faker for the whole run, so run n's input depends only on the seed and n.
  const faker = seededFaker(seed);
  for (let run = 1; run <= runs; run++) {
    const input = generate(faker);
    try {
      property(input);
    } catch (error) {
      throw new Error(
        `property failed on run ${run} of ${runs} (seed ${seed}; replay with AIQA_SEED=${seed}):\n` +
          `input: ${JSON.stringify(input)}\n${(error as Error).message}`,
        { cause: error },
      );
    }
  }
}

/** Generators for the inputs most properties here need. */
export const gen = {
  /** Text that includes the characters CSV and JSON have to escape, and some outside ASCII. */
  awkwardText(faker: Faker, maxLength = 12): string {
    const pieces = ['a', 'Z', '7', ' ', ',', '"', '\n', '\r\n', "'", 'é', '—', '€', '\\', '\t'];
    const length = faker.number.int({ min: 0, max: maxLength });
    return Array.from({ length }, () => faker.helpers.arrayElement(pieces)).join('');
  },
  /** A card number of 13 to 19 digits, as people write it: plain, or in groups of four. */
  cardNumber(faker: Faker): string {
    const digits = faker.string.numeric({
      length: faker.number.int({ min: 13, max: 19 }),
      allowLeadingZeros: false,
    });
    return faker.datatype.boolean()
      ? digits
      : (digits.match(/.{1,4}/g) ?? []).join(faker.helpers.arrayElement([' ', '-']));
  },
};
