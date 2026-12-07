import { expect, test } from '@playwright/test';

// Restful-Booker, a public practice API that anyone can write to. The smoke tests only read; the
// shape test checks a booking it made itself, since other people's bookings can hold anything
// (a null price, say).

test('the API is up @smoke', async ({ request }) => {
  const response = await request.get('/ping');
  expect(response.status()).toBe(201);
});

test('bookings are listed by id @smoke', async ({ request }) => {
  const response = await request.get('/booking');
  expect(response.ok()).toBe(true);
  const ids = (await response.json()) as { bookingid: number }[];
  expect(ids.length).toBeGreaterThan(0);
  expect(ids[0]).toEqual({ bookingid: expect.any(Number) });
});

test('a booking reads back in the documented shape', async ({ request }) => {
  const created = await request.post('/booking', {
    headers: { Accept: 'application/json' },
    data: {
      firstname: 'Ada',
      lastname: 'Lovelace',
      totalprice: 120,
      depositpaid: true,
      bookingdates: { checkin: '2030-01-01', checkout: '2030-01-03' },
    },
  });
  expect(created.ok()).toBe(true);
  const { bookingid } = (await created.json()) as { bookingid: number };
  const response = await request.get(`/booking/${bookingid}`, {
    headers: { Accept: 'application/json' },
  });
  // Other people use this API too: anyone can delete the booking between the two calls.
  test.skip(response.status() === 404, 'the booking was deleted meanwhile');
  expect(response.ok()).toBe(true);
  expect(await response.json()).toEqual(
    expect.objectContaining({
      firstname: expect.any(String),
      lastname: expect.any(String),
      totalprice: expect.any(Number),
      depositpaid: expect.any(Boolean),
      bookingdates: { checkin: expect.any(String), checkout: expect.any(String) },
    }),
  );
});
