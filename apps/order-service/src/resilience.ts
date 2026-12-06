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
