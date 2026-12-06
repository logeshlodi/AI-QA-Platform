import { describe, expect, it } from 'vitest';
import { isTransient, retryTransient } from '../src/resilience';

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
