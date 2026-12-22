// Unit tests for resilience: transient errors, retries, the circuit breaker and the bulkhead.
import { describe, expect, it } from 'vitest';
import { Bulkhead, CircuitBreaker, isTransient, RejectedError, retryTransient } from '../src/resilience';

describe('isTransient', () => {
  it('knows socket errors, Postgres connection codes and the drivers network errors', () => {
    expect(isTransient(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toBe(true);
    expect(isTransient(Object.assign(new Error('x'), { code: '57P01' }))).toBe(true);
    expect(isTransient(Object.assign(new Error('x'), { name: 'MongoServerSelectionError' }))).toBe(true);
    expect(isTransient(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(
      isTransient(new Error('outer', { cause: Object.assign(new Error('in'), { code: 'ECONNRESET' }) })),
    ).toBe(true);
    expect(isTransient(new AggregateError([Object.assign(new Error('x'), { code: 'ETIMEDOUT' })]))).toBe(
      true,
    );
  });
  it('treats bugs and bad data as permanent', () => {
    expect(isTransient(new TypeError('cannot read properties of undefined'))).toBe(false);
    expect(isTransient(Object.assign(new Error('x'), { code: '23505' }))).toBe(false); // unique_violation
    expect(isTransient(undefined)).toBe(false);
  });
});

describe('retryTransient', () => {
  const clock = () => {
    let t = 0;
    return { now: () => t, sleep: async (ms: number) => void (t += ms) };
  };

  it('retries a transient failure with doubling pauses until it works', async () => {
    const c = clock();
    const pauses: number[] = [];
    let calls = 0;
    const result = await retryTransient(
      async () => {
        calls += 1;
        if (calls < 4) throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' });
        return 'ok';
      },
      { maxMs: 60_000, firstPauseMs: 100, ...c, onRetry: (_e, _a, ms) => pauses.push(ms) },
    );
    expect(result).toBe('ok');
    expect(pauses).toEqual([100, 200, 400]);
  });

  it('rethrows a permanent error at once', async () => {
    let calls = 0;
    await expect(
      retryTransient(
        async () => {
          calls += 1;
          throw new TypeError('bug');
        },
        { maxMs: 60_000, ...clock() },
      ),
    ).rejects.toThrow('bug');
    expect(calls).toBe(1);
  });

  it('gives up once the next pause would pass maxMs, and caps the pause', async () => {
    const c = clock();
    const pauses: number[] = [];
    await expect(
      retryTransient(
        async () => {
          throw Object.assign(new Error('down'), { code: '57P03' });
        },
        {
          maxMs: 10_000,
          firstPauseMs: 1000,
          maxPauseMs: 3000,
          ...c,
          onRetry: (_e, _a, ms) => pauses.push(ms),
        },
      ),
    ).rejects.toThrow('down');
    expect(pauses).toEqual([1000, 2000, 3000, 3000]);
  });
});

describe('CircuitBreaker', () => {
  const failing = () => Promise.reject(new Error('down'));
  const ok = () => Promise.resolve('ok');

  it('opens after the threshold, fails fast while open, then lets one trial through', async () => {
    let t = 0;
    const states: string[] = [];
    const breaker = new CircuitBreaker({
      failureThreshold: 3,
      openMs: 1000,
      now: () => t,
      onStateChange: (s) => states.push(s),
    });
    for (let i = 0; i < 3; i++) await expect(breaker.call(failing)).rejects.toThrow('down');
    expect(breaker.current).toBe('open');

    let reached = 0;
    await expect(breaker.call(() => (reached++, ok()))).rejects.toThrow(RejectedError);
    expect(reached).toBe(0); // the dependency was not called

    t = 1000;
    expect(breaker.current).toBe('half-open');
    await expect(breaker.call(ok)).resolves.toBe('ok');
    expect(breaker.current).toBe('closed');
    expect(states).toEqual(['open', 'half-open', 'closed']);
  });

  it('a failed trial opens it again for another full period', async () => {
    let t = 0;
    const breaker = new CircuitBreaker({ failureThreshold: 1, openMs: 500, now: () => t });
    await expect(breaker.call(failing)).rejects.toThrow();
    t = 500;
    await expect(breaker.call(failing)).rejects.toThrow('down');
    t = 999;
    expect(breaker.current).toBe('open');
    t = 1000;
    expect(breaker.current).toBe('half-open');
  });

  it('a success resets the count of failures in a row', async () => {
    const breaker = new CircuitBreaker({ failureThreshold: 2, openMs: 1000 });
    await expect(breaker.call(failing)).rejects.toThrow();
    await breaker.call(ok);
    await expect(breaker.call(failing)).rejects.toThrow();
    expect(breaker.current).toBe('closed');
  });
});

describe('Bulkhead', () => {
  it('runs at most maxConcurrent at once, queues up to maxQueued, refuses the rest', async () => {
    const bulkhead = new Bulkhead({ maxConcurrent: 2, maxQueued: 1 });
    const gates: (() => void)[] = [];
    const slow = () => new Promise<string>((resolve) => gates.push(() => resolve('done')));
    const calls = [bulkhead.call(slow), bulkhead.call(slow), bulkhead.call(slow)];
    await expect(bulkhead.call(slow)).rejects.toThrow(/bulkhead full/);
    await Promise.resolve();
    expect(bulkhead.active).toBe(2);
    expect(gates).toHaveLength(2); // the third is waiting, not running
    gates.shift()!();
    await calls[0];
    await new Promise((r) => setImmediate(r));
    expect(gates).toHaveLength(2); // the queued call took the freed slot
    gates.forEach((open) => open());
    await Promise.all(calls);
    expect(bulkhead.active).toBe(0);
    expect(bulkhead.peak).toBe(2);
  });
});

describe('isTransient: a socket closed under fetch', () => {
  it('treats "other side closed" from undici as transient, as fetch reports it', () => {
    const closed = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }),
    });
    expect(isTransient(closed)).toBe(true);
  });
});
