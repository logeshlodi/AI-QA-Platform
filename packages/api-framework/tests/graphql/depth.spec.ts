import { z } from 'zod';
import { expect, test } from '../../src/fixtures';
import { expectSchema } from '../../src/schemas/expect-schema';

// The parts of GraphQL a client leans on beyond one query with a variable (countries.spec.ts):
// aliases, fragments, directives, nested lists with filters, introspection, operationName, and how
// a server reports a variable that is missing. All against the public countries API.

test.describe('GraphQL depth: countries API', () => {
  test('aliases ask for the same field twice with different arguments', async ({ countries }) => {
    const result = await countries.query<unknown>(
      '{ india: country(code: "IN") { name } japan: country(code: "JP") { name } }',
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ india: { name: 'India' }, japan: { name: 'Japan' } });
  });

  test('a fragment is spread into the selection, beside fields of its own', async ({ countries }) => {
    const result = await countries.query<unknown>(`
      fragment Basics on Country { name capital }
      query { country(code: "FR") { ...Basics currency __typename } }`);
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      country: { name: 'France', capital: 'Paris', currency: 'EUR', __typename: 'Country' },
    });
  });

  test('@include and @skip leave a field out, driven by a variable', async ({ countries }) => {
    const query = `query ($withCapital: Boolean!) {
      country(code: "IN") { name capital @include(if: $withCapital) currency @skip(if: $withCapital) }
    }`;
    expect((await countries.query(query, { withCapital: true })).data).toEqual({
      country: { name: 'India', capital: 'New Delhi' },
    });
    expect((await countries.query(query, { withCapital: false })).data).toEqual({
      country: { name: 'India', currency: 'INR' },
    });
  });

  test('a filtered list and a nested list answer in the shape asked for', async ({ countries }) => {
    const shape = z.object({
      countries: z.array(z.object({ code: z.string().length(2) })).min(1),
      continent: z.object({ name: z.string(), countries: z.array(z.object({ code: z.string() })).min(1) }),
    });
    const result = await countries.query(`{
      countries(filter: { continent: { eq: "OC" } }) { code }
      continent(code: "EU") { name countries { code } }
    }`);
    expect(result.errors).toBeUndefined();
    const data = expectSchema(shape, result.data);
    expect(data.countries.map((c) => c.code)).toEqual(expect.arrayContaining(['AU', 'NZ']));
    expect(data.continent.name).toBe('Europe');
    expect(data.continent.countries.map((c) => c.code)).toEqual(expect.arrayContaining(['FR', 'DE']));
  });

  test('introspection describes the schema, so a client can be generated from it', async ({ countries }) => {
    const result = await countries.query<{ __type: { kind: string; fields: { name: string }[] } }>(
      '{ __type(name: "Country") { kind fields { name } } }',
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.__type.kind).toBe('OBJECT');
    expect(result.data?.__type.fields.map((f) => f.name)).toEqual(
      expect.arrayContaining(['code', 'name', 'capital', 'currency', 'continent', 'languages']),
    );
  });

  test('operationName picks one operation from a document that holds two', async ({ countries }) => {
    const document = `
      query Capital { country(code: "IN") { capital } }
      query Currency { country(code: "IN") { currency } }`;
    expect((await countries.query(document, {}, 'Currency')).data).toEqual({ country: { currency: 'INR' } });
    expect((await countries.query(document, {}, 'Capital')).data).toEqual({
      country: { capital: 'New Delhi' },
    });

    const unnamed = await countries.query(document);
    expect(unnamed.data).toBeUndefined();
    expect(unnamed.errors?.length).toBeGreaterThan(0);
  });

  test('a required variable that is not sent is an error naming the variable', async ({ countries }) => {
    const result = await countries.query('query ($code: ID!) { country(code: $code) { name } }');
    expect(result.data).toBeUndefined();
    expect(result.errors?.[0]?.message).toContain('$code');
  });
});
