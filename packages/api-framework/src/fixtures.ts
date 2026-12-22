// The API fixtures: the clients for each service, including a booking client already signed in.
import { test as base } from '@playwright/test';
import { correlated, resolveTarget, testCorrelation } from '@aiqa/shared';
import { BookingClient } from './clients/booking.client';
import { GraphQlClient } from './clients/graphql.client';
import { SoapClient } from './clients/soap.client';

interface ApiFixtures {
  bookings: BookingClient;
  /** A BookingClient that is already authenticated for update and delete calls. */
  adminBookings: BookingClient;
  countries: GraphQlClient;
  calculator: SoapClient;
}

export const test = base.extend<ApiFixtures>({
  // Every API call sends x-request-id and traceparent, and is logged as one JSON line attached to the
  // test (api-calls.jsonl), so a failure can be followed into the service's logs and traces.
  request: async ({ request }, use, testInfo) => {
    const t = testCorrelation(testInfo);
    await use(correlated(request, t.correlation, t.record));
    await t.done();
  },
  bookings: async ({ request }, use) => use(new BookingClient(request)),
  adminBookings: async ({ request }, use) => {
    const client = new BookingClient(request);
    await client.authenticate();
    await use(client);
  },
  countries: async ({ request }, use) => use(new GraphQlClient(request, resolveTarget('countries').baseUrl)),
  calculator: async ({ request }, use) =>
    use(
      new SoapClient(
        request,
        `${resolveTarget('soapCalculator').baseUrl}/calculator.asmx`,
        'http://tempuri.org/',
      ),
    ),
});
export { expect } from '@playwright/test';
