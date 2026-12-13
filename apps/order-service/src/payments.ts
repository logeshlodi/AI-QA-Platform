import { describeResponse } from '@aiqa/payments';
import { z } from 'zod';
import { Bulkhead, CircuitBreaker, isTransient, RejectedError, type BreakerState } from './resilience';

/**
 * The order service's outbound neighbour: a payment gateway that authorises the order's amount before
 * stock is reserved, and voids the authorisation if the order is then rejected (the saga's
 * compensation, sent through the outbox). In the Docker stack the gateway is WireMock (service
 * virtualisation, infrastructure/docker/wiremock), reached through Toxiproxy so the resilience specs
 * can add latency and drop connections. Off when PAYMENT_URL is unset: every order is then unpaid.
 *
 * Every call has, from the inside out:
 *   a timeout          one slow answer cannot hold an order for ever
 *   a bulkhead         at most N calls in flight; beyond a small queue, refused at once
 *   a circuit breaker  after repeated failures, fail fast for a while instead of piling on
 *   retries            for timeouts, dropped connections, 5xx and 429 only, with growing pauses;
 *                      safe because the gateway deduplicates on the Idempotency-Key (the order id)
 *
 * Response codes are ISO 8583 field 39 codes (00 approved, 51 insufficient funds, 91 issuer down),
 * explained by @aiqa/payments.
 */
export interface PaymentConfig {
  url: string;
  timeoutMs: number;
  retries: number;
  breakerFailures: number;
  breakerOpenMs: number;
  maxConcurrent: number;
  maxQueued: number;
}

export type Authorisation =
  | { kind: 'approved'; authorisationId: string; responseCode: string }
  | { kind: 'declined'; responseCode: string; reason: string }
  | { kind: 'unavailable'; reason: string };

export interface OrderToPay {
  id: string;
  customerId: string;
  totalCents: number;
  currency: string;
}

const authorisationAnswer = z.object({
  authorisationId: z.string().min(1).max(64),
  responseCode: z.string().regex(/^[0-9A-Z]{2}$/),
});

/** Not worth retrying: the gateway understood the request and said no (4xx other than 429). */
class PermanentError extends Error {}

export interface PaymentGateway {
  authorise(order: OrderToPay): Promise<Authorisation>;
  /** Undoes an authorisation; throws when it could not, so the outbox tries again later. */
  void(authorisationId: string, orderId: string): Promise<void>;
  breakerState(): BreakerState;
  bulkheadPeak(): number;
}

export interface GatewayDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  onCall?: (operation: 'authorise' | 'void', outcome: string, seconds: number) => void;
  onBreakerChange?: (state: BreakerState) => void;
  /** Wraps each HTTP call in a client span and supplies its trace headers. */
  trace?: <T>(name: string, fn: (headers: Record<string, string>) => Promise<T>) => Promise<T>;
}

export function createPaymentGateway(config: PaymentConfig, deps: GatewayDeps = {}): PaymentGateway {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const trace = deps.trace ?? (<T>(_name: string, fn: (h: Record<string, string>) => Promise<T>) => fn({}));
  const breaker = new CircuitBreaker({
    failureThreshold: config.breakerFailures,
    openMs: config.breakerOpenMs,
    onStateChange: deps.onBreakerChange,
  });
  const bulkhead = new Bulkhead({ maxConcurrent: config.maxConcurrent, maxQueued: config.maxQueued });

  /** One HTTP call through the bulkhead and breaker, with its own timeout. */
  async function once(path: string, name: string, body: unknown, idempotencyKey: string): Promise<unknown> {
    return breaker.call(() =>
      bulkhead.call(async () => {
        const response = await trace(name, (traceHeaders) =>
          doFetch(`${config.url}${path}`, {
            method: 'POST',
            headers: {
              ...traceHeaders,
              'content-type': 'application/json',
              'idempotency-key': idempotencyKey,
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(config.timeoutMs),
          }),
        );
        if (response.status >= 500 || response.status === 429)
          throw Object.assign(new Error(`payment gateway answered ${response.status}`), {
            code: 'ECONNRESET',
          });
        if (!response.ok) throw new PermanentError(`payment gateway refused the request: ${response.status}`);
        return response.status === 204 ? undefined : response.json();
      }),
    );
  }

  const retryable = (error: unknown) =>
    !(error instanceof RejectedError) &&
    !(error instanceof PermanentError) &&
    ((error as Error).name === 'TimeoutError' || isTransient(error));

  const outcomeOf = (error: unknown) =>
    error instanceof RejectedError
      ? error.reason
      : (error as Error).name === 'TimeoutError'
        ? 'timeout'
        : error instanceof PermanentError
          ? 'refused'
          : 'failed';

  async function withRetries(operation: 'authorise' | 'void', fn: () => Promise<unknown>): Promise<unknown> {
    const started = performance.now();
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await fn();
        deps.onCall?.(operation, 'ok', (performance.now() - started) / 1000);
        return result;
      } catch (error) {
        if (!retryable(error) || attempt >= config.retries) {
          deps.onCall?.(operation, outcomeOf(error), (performance.now() - started) / 1000);
          throw error;
        }
        await sleep(100 * 2 ** attempt);
      }
    }
  }

  return {
    async authorise(order) {
      try {
        const answer = authorisationAnswer.parse(
          await withRetries('authorise', () =>
            once(
              '/payments/authorisations',
              'payment authorise',
              {
                orderId: order.id,
                customerId: order.customerId,
                amountMinor: order.totalCents,
                currency: order.currency,
              },
              order.id,
            ),
          ),
        );
        const meaning = describeResponse(answer.responseCode);
        if (meaning.outcome === 'approved')
          return {
            kind: 'approved',
            authorisationId: answer.authorisationId,
            responseCode: answer.responseCode,
          };
        if (meaning.outcome === 'retry')
          return {
            kind: 'unavailable',
            reason: `payment issuer unavailable: ${meaning.meaning} (${meaning.code})`,
          };
        return {
          kind: 'declined',
          responseCode: answer.responseCode,
          reason: `payment declined: ${meaning.meaning} (${meaning.code})`,
        };
      } catch (error) {
        if (error instanceof z.ZodError)
          return { kind: 'unavailable', reason: 'payment gateway answered nonsense' };
        if (error instanceof PermanentError)
          return { kind: 'declined', responseCode: '30', reason: error.message };
        if (error instanceof RejectedError)
          return { kind: 'unavailable', reason: `payment service unavailable (${error.reason})` };
        if ((error as Error).name === 'TimeoutError')
          return {
            kind: 'unavailable',
            reason: `payment service unavailable (no answer within ${config.timeoutMs} ms)`,
          };
        return { kind: 'unavailable', reason: 'payment service unavailable' };
      }
    },
    async void(authorisationId, orderId) {
      await withRetries('void', () =>
        once(
          `/payments/authorisations/${encodeURIComponent(authorisationId)}/void`,
          'payment void',
          { orderId },
          `void-${orderId}`,
        ),
      );
    },
    breakerState: () => breaker.current,
    bulkheadPeak: () => bulkhead.peak,
  };
}

const paymentEnv = z.object({
  PAYMENT_URL: z.string().url(),
  PAYMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
  PAYMENT_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  PAYMENT_BREAKER_FAILURES: z.coerce.number().int().positive().default(5),
  PAYMENT_BREAKER_OPEN_MS: z.coerce.number().int().positive().default(10_000),
  PAYMENT_MAX_CONCURRENT: z.coerce.number().int().positive().default(4),
  PAYMENT_MAX_QUEUED: z.coerce.number().int().min(0).default(8),
});

/** The gateway's settings from the environment; undefined when PAYMENT_URL is unset (no payments). */
export function paymentConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PaymentConfig | undefined {
  if (!env.PAYMENT_URL) return undefined;
  // A typo in a number (PAYMENT_TIMEOUT_MS=1s) fails at start-up with the variable's name, not as NaN later.
  const e = paymentEnv.parse(env);
  return {
    url: e.PAYMENT_URL.replace(/\/$/, ''),
    timeoutMs: e.PAYMENT_TIMEOUT_MS,
    retries: e.PAYMENT_RETRIES,
    breakerFailures: e.PAYMENT_BREAKER_FAILURES,
    breakerOpenMs: e.PAYMENT_BREAKER_OPEN_MS,
    maxConcurrent: e.PAYMENT_MAX_CONCURRENT,
    maxQueued: e.PAYMENT_MAX_QUEUED,
  };
}
