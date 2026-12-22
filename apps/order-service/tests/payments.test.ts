// Unit tests for the payment gateway client: approvals, ISO 8583 declines, retries, the circuit
// breaker and voids.
import { describe, expect, it } from 'vitest';
import { createPaymentGateway, paymentConfigFromEnv, type PaymentConfig } from '../src/payments';

const config: PaymentConfig = {
  url: 'http://gateway',
  timeoutMs: 50,
  retries: 2,
  breakerFailures: 3,
  breakerOpenMs: 60_000,
  maxConcurrent: 2,
  maxQueued: 2,
};
const order = { id: 'o-1', customerId: 'c-1', totalCents: 1234, currency: 'USD' };
const answer = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** A fetch that answers from a script, one entry per call, and records what it was asked. */
function scripted(...steps: (Response | Error | 'hang')[]) {
  const calls: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const step = steps.shift() ?? answer(500);
    if (step === 'hang')
      return new Promise((_, reject) =>
        init.signal!.addEventListener('abort', () =>
          reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' })),
        ),
      );
    if (step instanceof Error) throw step;
    return step;
  }) as unknown as typeof fetch;
  return { fake, calls };
}
const noSleep = async () => undefined;

describe('payment gateway client', () => {
  it('an approval carries the authorisation id; the order id is the idempotency key', async () => {
    const { fake, calls } = scripted(answer(200, { authorisationId: 'A-1', responseCode: '00' }));
    const gateway = createPaymentGateway(config, { fetch: fake, sleep: noSleep });
    expect(await gateway.authorise(order)).toEqual({
      kind: 'approved',
      authorisationId: 'A-1',
      responseCode: '00',
    });
    expect(calls[0]).toMatchObject({
      url: 'http://gateway/payments/authorisations',
      headers: { 'idempotency-key': 'o-1' },
      body: { orderId: 'o-1', amountMinor: 1234, currency: 'USD' },
    });
  });

  it('an ISO 8583 decline code becomes a decline with its meaning, and is not retried', async () => {
    const { fake, calls } = scripted(answer(200, { authorisationId: 'A-2', responseCode: '51' }));
    const gateway = createPaymentGateway(config, { fetch: fake, sleep: noSleep });
    expect(await gateway.authorise(order)).toEqual({
      kind: 'declined',
      responseCode: '51',
      reason: 'payment declined: Insufficient funds (51)',
    });
    expect(calls).toHaveLength(1);
  });

  it('retries 5xx, dropped connections and timeouts, then succeeds', async () => {
    const dropped = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    const { fake, calls } = scripted(
      answer(503),
      dropped,
      answer(200, { authorisationId: 'A-3', responseCode: '00' }),
    );
    const gateway = createPaymentGateway(config, { fetch: fake, sleep: noSleep });
    expect((await gateway.authorise(order)).kind).toBe('approved');
    expect(calls).toHaveLength(3);
  });

  it('gives up after its retries and says the service is unavailable; a 4xx is not retried', async () => {
    const timeouts = scripted('hang', 'hang', 'hang');
    const slow = createPaymentGateway(config, { fetch: timeouts.fake, sleep: noSleep });
    expect(await slow.authorise(order)).toEqual({
      kind: 'unavailable',
      reason: 'payment service unavailable (no answer within 50 ms)',
    });
    expect(timeouts.calls).toHaveLength(3);

    const refused = scripted(answer(422, { error: 'bad currency' }));
    const strict = createPaymentGateway(config, { fetch: refused.fake, sleep: noSleep });
    expect((await strict.authorise(order)).kind).toBe('declined');
    expect(refused.calls).toHaveLength(1);
  });

  it('opens the breaker after repeated failures and then fails fast without calling', async () => {
    const { fake, calls } = scripted(answer(500), answer(500), answer(500));
    const states: string[] = [];
    const gateway = createPaymentGateway(
      { ...config, retries: 0 },
      { fetch: fake, sleep: noSleep, onBreakerChange: (s) => states.push(s) },
    );
    for (let i = 0; i < 3; i++) expect((await gateway.authorise(order)).kind).toBe('unavailable');
    expect(gateway.breakerState()).toBe('open');
    expect(await gateway.authorise(order)).toEqual({
      kind: 'unavailable',
      reason: 'payment service unavailable (circuit-open)',
    });
    expect(calls).toHaveLength(3);
    expect(states).toEqual(['open']);
  });

  it('an issuer-unavailable code (91) means try later, not declined', async () => {
    const { fake } = scripted(answer(200, { authorisationId: 'A-4', responseCode: '91' }));
    expect(
      await createPaymentGateway(config, { fetch: fake, sleep: noSleep }).authorise(order),
    ).toMatchObject({ kind: 'unavailable' });
  });

  it('void posts to the authorisation and throws when it cannot, for the outbox to retry', async () => {
    const ok = scripted(answer(204));
    await createPaymentGateway(config, { fetch: ok.fake, sleep: noSleep }).void('A-1', 'o-1');
    expect(ok.calls[0]).toMatchObject({
      url: 'http://gateway/payments/authorisations/A-1/void',
      headers: { 'idempotency-key': 'void-o-1' },
    });

    const down = scripted(answer(500), answer(500), answer(500));
    await expect(
      createPaymentGateway(config, { fetch: down.fake, sleep: noSleep }).void('A-1', 'o-1'),
    ).rejects.toThrow(/500/);
  });

  it('is off without PAYMENT_URL, and reads its limits from the environment', () => {
    expect(paymentConfigFromEnv({})).toBeUndefined();
    expect(paymentConfigFromEnv({ PAYMENT_URL: 'http://g/', PAYMENT_MAX_CONCURRENT: '2' })).toMatchObject({
      url: 'http://g',
      maxConcurrent: 2,
      timeoutMs: 2000,
    });
    expect(() => paymentConfigFromEnv({ PAYMENT_URL: 'http://g', PAYMENT_TIMEOUT_MS: '1s' })).toThrow(
      /PAYMENT_TIMEOUT_MS/,
    );
  });
});
