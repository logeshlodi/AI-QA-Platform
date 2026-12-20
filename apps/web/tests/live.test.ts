import { describe, expect, it } from 'vitest';
import { progressStream, sseFrame } from '../src/lib/live-stream';

// The live progress stream (Phase 12, I8): an event each time what it reads changes, the end once
// the work is done or the time is up, and nothing more after it.

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return text;
    text += decoder.decode(value);
  }
}

describe('progressStream', () => {
  it('sends each change once, and ends when the work is done', async () => {
    const reads = [{ step: 1 }, { step: 1 }, { step: 2 }, { step: 3 }];
    let i = 0;
    const text = await readAll(
      progressStream(
        { read: () => reads[Math.min(i++, reads.length - 1)], done: (s) => s?.step === 3 },
        { intervalMs: 5 },
      ),
    );
    expect(text).toBe(
      [
        sseFrame('progress', { step: 1 }),
        sseFrame('progress', { step: 2 }),
        sseFrame('progress', { step: 3 }),
        sseFrame('end', { reason: 'done' }),
      ].join(''),
    );
  });

  it('ends at the time limit when the work never finishes, with a heartbeat while it is quiet', async () => {
    const text = await readAll(
      progressStream(
        { read: () => ({ step: 1 }), done: () => false },
        { intervalMs: 5, heartbeatMs: 10, maxMs: 40 },
      ),
    );
    expect(text.startsWith(sseFrame('progress', { step: 1 }))).toBe(true);
    expect(text).toContain(': still here\n\n');
    expect(text.endsWith(sseFrame('end', { reason: 'timeout' }))).toBe(true);
  });

  it('ends at once when there is nothing to follow, and skips a read that throws', async () => {
    expect(await readAll(progressStream({ read: () => undefined, done: (s) => !s }))).toBe(
      sseFrame('progress', null) + sseFrame('end', { reason: 'done' }),
    );
    let i = 0;
    const text = await readAll(
      progressStream(
        {
          read: () => {
            if (i++ === 0) throw new SyntaxError('cut short');
            return { ok: true };
          },
          done: (s) => s?.ok === true,
        },
        { intervalMs: 5 },
      ),
    );
    expect(text).toBe(sseFrame('progress', { ok: true }) + sseFrame('end', { reason: 'done' }));
  });

  it('closes without an end event when the browser goes away', async () => {
    const abort = new AbortController();
    abort.abort();
    expect(
      await readAll(progressStream({ read: () => ({ a: 1 }), done: () => false }, { signal: abort.signal })),
    ).toBe('');
  });

  it('keeps each event on one data line', () => {
    expect(sseFrame('progress', { text: 'two\nlines' })).toBe(
      'event: progress\ndata: {"text":"two\\nlines"}\n\n',
    );
  });
});
