import { expect, expectSchema, test, tokenSchema } from '@logeshlodi/api-framework';

// The API client fixture and a zod schema check, from the published @logeshlodi/api-framework.
test('Restful-Booker answers its health check and gives a token', async ({ bookings }) => {
  expect((await bookings.ping()).status()).toBe(201);
  const response = await bookings.createToken();
  expect(response.status()).toBe(200);
  expectSchema(tokenSchema, await response.json());
});
