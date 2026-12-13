/**
 * Riding out a dependency that stops for a while (Postgres restarting, Kafka failing over): the
 * dependency-failure load profile stops each one for 30 s under load and checks no order is lost.
 *
 * A transient error is retried with growing pauses instead of ending the process; anything else
 * (a bug, bad data) still fails fast. Kafka's committed offset only moves after a message is
 * handled, so a message being retried is never skipped.
 */

/** Node socket errors, Postgres connection and shutdown codes, and the drivers' network errors. */
const TRANSIENT_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  // Node's fetch (undici) when the other side closes the connection mid-request: a reset seen
  // through a proxy such as Toxiproxy (found by the payment-faults spec).
  'UND_ERR_SOCKET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (starting up)
  '08000', // connection_exception
  '08003', // connection_does_not_exist
  '08006', // connection_failure
  '53300', // too_many_connections
]);
const TRANSIENT_NAMES = /Mongo(Network|ServerSelection|NotConnected)Error|NetworkError|TimeoutError/;
const TRANSIENT_MESSAGES =
  /Connection terminated|connection (closed|ended|refused)|ECONNREFUSED|socket hang up/i;

export function isTransient(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown; errors?: unknown };
  if (typeof e.code === 'string' && TRANSIENT_CODES.has(e.code)) return true;
  if (typeof e.name === 'string' && TRANSIENT_NAMES.test(e.name)) return true;
  if (typeof e.message === 'string' && TRANSIENT_MESSAGES.test(e.message)) return true;
  if (Array.isArray(e.errors) && e.errors.some(isTransient)) return true; // AggregateError
  return e.cause !== undefined && e.cause !== error && isTransient(e.cause);
}

export interface RetryOptions {
  /** Give up (and rethrow) after this long. */
  maxMs: number;
  /** First pause; each next one is twice as long, up to maxPauseMs. */
  firstPauseMs?: number;
  maxPauseMs?: number;
  onRetry?: (error: unknown, attempt: number, pauseMs: number) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** Runs fn; on a transient error waits and runs it again, until it succeeds or maxMs has passed. */
export async function retryTransient<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const started = now();
  let pause = options.firstPauseMs ?? 500;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (!isTransient(error) || now() - started + pause > options.maxMs) throw error;
      options.onRetry?.(error, attempt, pause);
      await sleep(pause);
      pause = Math.min(pause * 2, options.maxPauseMs ?? 10_000);
    }
  }
}

/** Thrown, without calling the dependency, while the breaker is open or the bulkhead is full. */
export class RejectedError extends Error {
  constructor(
    message: string,
    readonly reason: 'circuit-open' | 'bulkhead-full',
  ) {
    super(message);
    this.name = 'RejectedError';
  }
}

export type BreakerState = 'closed' | 'open' | 'half-open';

/**
 * A circuit breaker: after `failureThreshold` failures in a row it opens, and for `openMs` every call
 * fails at once without reaching the dependency, so a struggling neighbour is not buried in retries
 * and our callers are not kept waiting on timeouts. Then one trial call goes through (half-open):
 * success closes the breaker, failure opens it again.
 */
export class CircuitBreaker {
  private state: BreakerState = 'closed';
  private failures = 0;
  private openedAt = 0;
  private trialInFlight = false;

  constructor(
    private readonly options: {
      failureThreshold: number;
      openMs: number;
      now?: () => number;
      onStateChange?: (state: BreakerState) => void;
    },
  ) {}

  get current(): BreakerState {
    if (this.state === 'open' && this.now() - this.openedAt >= this.options.openMs) this.move('half-open');
    return this.state;
  }

  async call<T>(fn: () => Promise<T>): Promise<T> {
    const state = this.current;
    if (state === 'open' || (state === 'half-open' && this.trialInFlight))
      throw new RejectedError('circuit open: the dependency failed repeatedly', 'circuit-open');
    if (state === 'half-open') this.trialInFlight = true;
    try {
      const result = await fn();
      this.failures = 0;
      if (this.state !== 'closed') this.move('closed');
      return result;
    } catch (error) {
      this.failures++;
      if (this.state === 'half-open' || this.failures >= this.options.failureThreshold) {
        this.openedAt = this.now();
        this.move('open');
      }
      throw error;
    } finally {
      if (state === 'half-open') this.trialInFlight = false;
    }
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private move(state: BreakerState): void {
    this.state = state;
    this.options.onStateChange?.(state);
  }
}

/**
 * A bulkhead: at most `maxConcurrent` calls to one dependency at a time, and at most `maxQueued`
 * waiting for a turn; anything beyond that is refused at once. One slow neighbour can then tie up a
 * bounded share of the service, never all of it.
 */
export class Bulkhead {
  private running = 0;
  private readonly queue: (() => void)[] = [];
  /** The most calls that ever ran at once: the resilience spec checks it never passes the limit. */
  peak = 0;

  constructor(private readonly options: { maxConcurrent: number; maxQueued: number }) {}

  get active(): number {
    return this.running;
  }

  async call<T>(fn: () => Promise<T>): Promise<T> {
    if (this.running >= this.options.maxConcurrent) {
      if (this.queue.length >= this.options.maxQueued)
        throw new RejectedError('bulkhead full: too many calls to the dependency in flight', 'bulkhead-full');
      // The slot is handed over by the call that finishes (running stays the same).
      await new Promise<void>((resolve) => this.queue.push(resolve));
    } else {
      this.running++;
    }
    this.peak = Math.max(this.peak, this.running);
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.running--;
    }
  }
}
