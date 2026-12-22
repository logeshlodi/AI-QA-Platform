// Unit tests for synthetic-stack.mjs, the scheduled probe of our own stack.
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain ESM script with no type declarations
import { metricsText, runSteps } from '../synthetic-stack.mjs';

/** A clock that moves 100 ms every time it is read. */
const ticking = () => {
  let t = 0;
  return () => (t += 100);
};

describe('synthetic:stack: the scheduled probe of our own stack', () => {
  it('runs the steps in order and times each one', async () => {
    const order: string[] = [];
    const result = await runSteps(
      [
        ['ready', async () => order.push('ready')],
        ['order', async () => order.push('order')],
      ],
      ticking(),
    );
    expect(order).toEqual(['ready', 'order']);
    expect(result).toEqual({
      ok: true,
      steps: [
        { name: 'ready', ok: true, ms: 100 },
        { name: 'order', ok: true, ms: 100 },
      ],
      finishedAt: 500,
    });
  });

  it('stops at the first step that fails and says which, and why', async () => {
    let ranAfter = false;
    const result = await runSteps(
      [
        ['token', async () => {}],
        [
          'decided',
          async () => {
            throw new Error('the order was rejected, not confirmed');
          },
        ],
        [
          'web',
          async () => {
            ranAfter = true;
          },
        ],
      ],
      ticking(),
    );
    expect(ranAfter).toBe(false);
    expect(result).toMatchObject({
      ok: false,
      failed: 'decided',
      error: 'the order was rejected, not confirmed',
    });
  });

  it('pushes success, each step and when it ran, as Prometheus text', () => {
    const text = metricsText({
      ok: false,
      steps: [
        { name: 'ready', ok: true, ms: 12 },
        { name: 'decided', ok: false, ms: 30_000 },
      ],
      finishedAt: 1_797_000_000_500,
    });
    expect(text).toContain('aiqa_synthetic_success 0\n');
    expect(text).toContain('aiqa_synthetic_step_seconds{step="ready",ok="true"} 0.012\n');
    expect(text).toContain('aiqa_synthetic_step_seconds{step="decided",ok="false"} 30.000\n');
    expect(text).toContain('aiqa_synthetic_last_run_seconds 1797000001\n');
    expect(text.endsWith('\n')).toBe(true);
  });
});
